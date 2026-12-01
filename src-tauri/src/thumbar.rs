// Windows taskbar transport: the Previous / Play-Pause / Next buttons that
// appear on the taskbar thumbnail when you hover Cloudy's icon.
//
// The buttons are registered with ITaskbarList3 and report back as ordinary
// WM_COMMAND messages on the window, so a window subclass turns those into the
// same `media:action` events the tray menu and the media keys already use.
// Everything else (renderer, player store) stays exactly as it was.

#[cfg(windows)]
mod imp {
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        DefSubclassProc, SetWindowSubclass, ITaskbarList3, TaskbarList, THUMBBUTTON, THB_FLAGS, THB_ICON, THB_TOOLTIP,
    };
    use windows::Win32::UI::WindowsAndMessaging::{CreateIconIndirect, HICON, ICONINFO, WM_COMMAND};

    const BUTTON_PREVIOUS: u32 = 101;
    const BUTTON_PLAYPAUSE: u32 = 102;
    const BUTTON_NEXT: u32 = 103;
    const SUBCLASS_ID: usize = 0xC10D;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static ATTACHED: AtomicIsize = AtomicIsize::new(0);
    static PLAYING: AtomicBool = AtomicBool::new(false);

    #[derive(Clone, Copy, PartialEq)]
    enum Glyph {
        Previous,
        Play,
        Pause,
        Next,
    }

    fn in_play(x: i32, y: i32) -> bool {
        x >= 4 && y >= 2 && y <= 13 && (x - 4) as f32 <= 8.0 * (1.0 - ((y as f32 - 8.0).abs() / 6.0)) + 0.5
    }

    fn in_pause(x: i32, y: i32) -> bool {
        (y >= 3 && y <= 12) && ((4..=6).contains(&x) || (9..=11).contains(&x))
    }

    fn in_next(x: i32, y: i32) -> bool {
        (y >= 3 && y <= 12 && (12..=13).contains(&x))
            || (x >= 3 && x <= 12 && y >= 2 && y <= 13 && (12 - x) as f32 <= 8.0 * (1.0 - ((y as f32 - 8.0).abs() / 6.0)) + 0.5)
    }

    fn in_previous(x: i32, y: i32) -> bool {
        (y >= 3 && y <= 12 && (2..=3).contains(&x))
            || (x >= 3 && x <= 12 && y >= 2 && y <= 13 && (x - 3) as f32 <= 8.0 * (1.0 - ((y as f32 - 8.0).abs() / 6.0)) + 0.5)
    }

    /// A 16×16 glyph with a thin dark edge, so it reads on a light and on a
    /// dark taskbar thumbnail alike.
    fn make_icon(glyph: Glyph) -> Option<HICON> {
        let side = 16i32;
        let filled: Vec<bool> = (0..side)
            .flat_map(|y| {
                (0..side).map(move |x| match glyph {
                    Glyph::Play => in_play(x, y),
                    Glyph::Pause => in_pause(x, y),
                    Glyph::Next => in_next(x, y),
                    Glyph::Previous => in_previous(x, y),
                })
            })
            .collect();

        let alpha = |x: i32, y: i32| -> bool {
            x >= 0 && y >= 0 && x < side && y < side && filled[(y * side + x) as usize]
        };

        let mut header = BITMAPINFO::default();
        header.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        header.bmiHeader.biWidth = side;
        // A negative height means top-down rows, which is the order drawn here.
        header.bmiHeader.biHeight = -side;
        header.bmiHeader.biPlanes = 1;
        header.bmiHeader.biBitCount = 32;
        header.bmiHeader.biCompression = BI_RGB.0;

        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let color = unsafe { CreateDIBSection(None, &header, DIB_RGB_COLORS, &mut bits, None, 0) }.ok()?;
        if bits.is_null() {
            unsafe {
                let _ = DeleteObject(color.into());
            }
            return None;
        }

        let pixels = unsafe { std::slice::from_raw_parts_mut(bits as *mut u8, (side * side * 4) as usize) };
        for y in 0..side {
            for x in 0..side {
                let index = ((y * side + x) * 4) as usize;
                let solid = alpha(x, y);
                let edge = !solid && (alpha(x - 1, y) || alpha(x + 1, y) || alpha(x, y - 1) || alpha(x, y + 1));
                let (r, g, b, a) = if solid {
                    (238u8, 238, 240, 255u8)
                } else if edge {
                    (24, 24, 28, 255)
                } else {
                    (0, 0, 0, 0)
                };
                // DIB pixels are BGRA.
                pixels[index] = b;
                pixels[index + 1] = g;
                pixels[index + 2] = r;
                pixels[index + 3] = a;
            }
        }

        // An all-zero 1bpp mask means "use the colour bitmap's own alpha".
        let mask_bits = vec![0u8; (side * 2) as usize];
        let mask = unsafe { CreateBitmap(side, side, 1, 1, Some(mask_bits.as_ptr() as *const _)) };

        let info = ICONINFO {
            fIcon: true.into(),
            xHotspot: 0,
            yHotspot: 0,
            hbmMask: mask,
            hbmColor: color,
        };
        let icon = unsafe { CreateIconIndirect(&info) }.ok();
        unsafe {
            let _ = DeleteObject(color.into());
            let _ = DeleteObject(mask.into());
        }
        icon
    }

    fn buttons(playing: bool, icons: &[HICON; 4]) -> [THUMBBUTTON; 3] {
        let mut previous = THUMBBUTTON::default();
        previous.iId = BUTTON_PREVIOUS;
        previous.hIcon = icons[0];
        previous.dwMask = THB_ICON | THB_TOOLTIP | THB_FLAGS;
        previous.dwFlags = windows::Win32::UI::Shell::THBF_ENABLED;
        write_tip(&mut previous, "Previous");

        let mut play = THUMBBUTTON::default();
        play.iId = BUTTON_PLAYPAUSE;
        play.hIcon = if playing { icons[2] } else { icons[1] };
        play.dwMask = THB_ICON | THB_TOOLTIP | THB_FLAGS;
        play.dwFlags = windows::Win32::UI::Shell::THBF_ENABLED;
        write_tip(&mut play, if playing { "Pause" } else { "Play" });

        let mut next = THUMBBUTTON::default();
        next.iId = BUTTON_NEXT;
        next.hIcon = icons[3];
        next.dwMask = THB_ICON | THB_TOOLTIP | THB_FLAGS;
        next.dwFlags = windows::Win32::UI::Shell::THBF_ENABLED;
        write_tip(&mut next, "Next");

        [previous, play, next]
    }

    fn write_tip(button: &mut THUMBBUTTON, tip: &str) {
        let units: Vec<u16> = tip.encode_utf16().take(button.szTip.len() - 1).collect();
        button.szTip[..units.len()].copy_from_slice(&units);
    }

    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if message == WM_COMMAND {
            let id = (wparam.0 & 0xFFFF) as u32;
            let action = match id {
                BUTTON_PREVIOUS => Some("previous"),
                BUTTON_PLAYPAUSE => Some("playpause"),
                BUTTON_NEXT => Some("next"),
                _ => None,
            };
            if let Some(action) = action {
                if let Some(app) = APP.get() {
                    let _ = app.emit("media:action", action.to_string());
                }
            }
        }
        DefSubclassProc(hwnd, message, wparam, lparam)
    }

    fn taskbar() -> Option<ITaskbarList3> {
        unsafe {
            // The window thread is already initialised by the windowing layer, so
            // a second call only reports the existing apartment.
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let list: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER).ok()?;
            list.HrInit().ok()?;
            Some(list)
        }
    }

    fn current_hwnd(app: &AppHandle) -> Option<HWND> {
        app.get_webview_window("main").and_then(|window| window.hwnd().ok())
    }

    /// Add the buttons to the window's taskbar thumbnail. Main thread only.
    fn install(app: &AppHandle, hwnd: HWND) -> bool {
        let Some(list) = taskbar() else { return false };
        let icons = [
            make_icon(Glyph::Previous),
            make_icon(Glyph::Play),
            make_icon(Glyph::Pause),
            make_icon(Glyph::Next),
        ];
        let (Some(previous), Some(play), Some(pause), Some(next)) = (icons[0], icons[1], icons[2], icons[3]) else {
            return false;
        };
        let icons = [previous, play, pause, next];
        let buttons = buttons(PLAYING.load(Ordering::SeqCst), &icons);
        if unsafe { list.ThumbBarAddButtons(hwnd, &buttons) }.is_err() {
            return false;
        }
        let _ = APP.set(app.clone());
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0);
        }
        true
    }

    /// Keep the middle button showing the right glyph and tooltip. Main thread.
    fn update(hwnd: HWND, playing: bool) -> bool {
        let Some(list) = taskbar() else { return false };
        let icons = [make_icon(Glyph::Previous), make_icon(Glyph::Play), make_icon(Glyph::Pause), make_icon(Glyph::Next)];
        let (Some(previous), Some(play), Some(pause), Some(next)) = (icons[0], icons[1], icons[2], icons[3]) else {
            return false;
        };
        let icons = [previous, play, pause, next];
        let buttons = buttons(playing, &icons);
        let middle = [THUMBBUTTON { dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS, ..buttons[1] }];
        unsafe { list.ThumbBarUpdateButtons(hwnd, &middle) }.is_ok()
    }

    pub fn apply(app: &AppHandle, playing: bool) -> bool {
        PLAYING.store(playing, Ordering::SeqCst);
        let Some(hwnd) = current_hwnd(app) else { return false };
        let raw = hwnd.0 as isize;
        if ATTACHED.load(Ordering::SeqCst) != raw {
            if !install(app, hwnd) {
                ATTACHED.store(0, Ordering::SeqCst);
                return false;
            }
            ATTACHED.store(raw, Ordering::SeqCst);
        }
        update(hwnd, playing)
    }

    /// Put the buttons back on a rebuilt window (the transparent-window setting
    /// replaces the whole window, and a new window starts without them).
    pub fn reattach(app: &AppHandle) -> bool {
        ATTACHED.store(0, Ordering::SeqCst);
        apply(app, PLAYING.load(Ordering::SeqCst))
    }

}

#[cfg(not(windows))]
mod imp {
    use tauri::AppHandle;

    pub fn apply(_app: &AppHandle, _playing: bool) -> bool {
        false
    }
    pub fn reattach(_app: &AppHandle) -> bool {
        false
    }
}

pub use imp::{apply, reattach};

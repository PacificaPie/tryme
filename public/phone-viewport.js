// Share the phone shell's breakpoint with recommendations and artwork.
// A rotation between matching orientations must not remount a running game.
export const PHONE_VIEWPORT = '(max-width:720px), (orientation:landscape) and (pointer:coarse) and (max-height:540px) and (max-width:1024px)';
export const phoneViewport = () => globalThis.matchMedia?.(PHONE_VIEWPORT);

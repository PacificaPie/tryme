# Fixed opening fonts

These are self-hosted WOFF2 subsets of the same six Google Fonts families used by
the original opening. They cover the fixed film's text, not user-authored cards.
All original requested styles/weights remain; identical variable-font responses
share one URL (11 CSS faces, 7 files, 277,336 bytes).

`manifest.json` records the character corpus, original download URLs, byte sizes
and SHA-256 checksums. Each family's SIL Open Font License is included (trailing whitespace normalized)
in `OFL-*.txt`. The licenses come from the matching `ofl/<family>/OFL.txt` in the
[Google Fonts repository](https://github.com/google/fonts).

Run `node scripts/opening-fonts.mjs` deliberately when changing the film's fixed
copy. It extracts JS string literals and visible HTML text, adds printable ASCII,
and requests the original families through the official
[Google Fonts text subset API](https://developers.google.com/fonts/docs/getting_started#optimizing_your_font_requests).
This fetch is **not** part of builds or visitor page loads. Review regenerated
files and screenshots because upstream fonts can change. Update the preload
list in `opening/index.html` if the unique filenames change. The asset test
checks text coverage, checksums and preload consistency without network access.

The visual timeline, calibration, warmup, image bytes and card drawings are
unchanged. Fonts and low-priority images begin downloading while the iframe's
scripts load. The 3-second resource budget starts with those preloads; slow script
downloads no longer restart a fresh 3-second wait. Missing resources still use the
existing fallback drawings. The parent retains its 12-second startup watchdog.

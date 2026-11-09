# Test images of the icon service

Encoded by ffmpeg on 2026-11-09, so the sniffer (`src/image.ts`) and the frame count (`src/frames.ts`) are checked
against a real encoder's containers, not only against bytes written by hand:

- `orange.*`: `-f lavfi -i color=c=orange:s=37x21 -frames:v 1`, 37 by 21 pixels; WebP through libwebp, lossy and
  lossless.
- `too-wide.png`: 2,049 by 2 pixels, re-encoded when the side cap moved to 2,048.
- `anim-12.gif`, `anim-12.png` (APNG, `-f apng`) and `anim-12.webp` (libwebp, `-loop 0`): `testsrc` at 64 by 64,
  12 frames each.
- `heavy-5x1024.gif`: 5 frames of 1,024 by 1,024, more than one 2,048 square in all, so it is refused.

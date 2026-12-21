# CineBox — product truth for the web surface

CineBox is an open-source Android and Google TV app that finds playable streams for a
title, checks them, and plays them in a native player built for theatre audio.

The site exists to do one job: convince someone with a Fire TV Stick, an Android TV box,
or an Android phone to download the APK from GitHub Releases, without a Play Store listing.

## Audience

- People who already sideload apps and know what an APK is.
- People who tried a streaming site, hit a dead link, and want the one that plays.
- People running low-RAM TVs and soundbars who care whether DTS-HD and Atmos survive.

They are technical enough to value specifics: byte ranges, decoder names, buffer targets,
memory ceilings. They are not looking for a lifestyle brand.

## Product facts the page must keep true

- Version `2.3.1`, universal APK, ~65 MB, Android 5.0+, no account, no telemetry.
- Player: Media3 with Jellyfin's FFmpeg decoder. DTS, DTS-HD, TrueHD, AC-3, E-AC-3, FLAC,
  Opus. 4K HEVC/HDR. Sideloaded subtitles. External players stay one tap away.
- Catalogue: federated client-side indexers including HDHub4u and 4KHDHub. The app probes
  releases and only offers prints that respond, including HTTP 206 range support.
- TV: leanback focus path, 2.5px focus ring, 1.12x lift, under 90MB idle on 1GB sticks.
- Vault: user-initiated downloads with resume, queue, pause, and delete on device.
- Updates: checked from GitHub Releases inside the app, size and SHA-256 verified.

## Page goals

1. Download the APK.
2. Understand why this app is different from a link list: it checks the print.
3. Trust the legal position: CineBox hosts nothing, and says so plainly.

## Non-goals

- No testimonials, ratings, user counts, or invented benchmarks.
- No Play Store framing, no account signup, no newsletter.
- No claims about catalogue size or availability.
- Never imply CineBox hosts or distributes media.

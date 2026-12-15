# hardsub-check-mcp

**Zero-dependency CLI & Model Context Protocol (MCP) Server** for video engineers, creators, and AI coding agents to inspect whether video subtitles are removable soft tracks or burned-in hardsubs — and generate exact FFmpeg cleanup & 3-frame QA commands.

Runs 100% locally via `ffprobe` (with automatic `ffmpeg -i` fallback). No API keys, no uploads, no npm runtime dependencies.

## Why this exists

Before trying to erase text or captions from a video, the single most important check is whether the words live in a separate subtitle stream (**softsubs**) or are baked into the RGB pixels (**hardsubs / burned-in captions**):

- **Soft subtitles** can be stripped losslessly in milliseconds (`-map 0 -map -0:s -c copy`) with zero re-encoding.
- **Burned-in subtitles, TikTok/CapCut overlays, and moving logos** cannot be removed by remuxing. You need the original editor project, a tight FFmpeg crop/`delogo` (for tiny static marks), or temporal AI video inpainting.

`hardsub-check-mcp` gives both humans (CLI) and AI assistants (Claude Desktop, Cursor, Windsurf, Antigravity) an instant deterministic check and safe FFmpeg commands.

## Features (3 MCP Tools)

1. **`inspect_video_subtitles`** — Probes a local MP4/MOV/MKV/WebM file and reports video resolution, duration, audio tracks, subtitle tracks (`subrip`, `ass`, `mov_text`, `webvtt`, `pgs`, etc.), and a clear verdict (`soft_subtitles_detected` vs `no_subtitle_track_detected`).
2. **`build_ffmpeg_cleanup_command`** — Generates copy-paste FFmpeg commands for:
   - `strip_soft_subtitles` (lossless stream removal)
   - `slice_test_clip` (lossless 5-second motion boundary slice)
   - `crop_bottom` (fixed bottom caption bar removal)
   - `delogo` (static corner mark interpolation, with moving-shot caveats)
3. **`build_boundary_frame_checks`** — Generates 3-frame PNG extraction commands (cue entry, mid-motion, cue exit) + a visual QA checklist before committing to a full-clip cleanup.

## Quick Start (MCP Server via Docker / GHCR)

Runs cleanly in an isolated container with `ffmpeg` pre-installed (mount your local media directory to `/work`):

```json
{
  "mcpServers": {
    "hardsub-check": {
      "command": "docker",
      "args": [
        "run",
        "-i",
        "--rm",
        "-v",
        "/path/to/videos:/work:ro",
        "ghcr.io/nuco1231231321/hardsub-check-mcp:1.0.0"
      ]
    }
  }
}
```

## Quick Start (Local Node.js CLI)

Requirements: Node.js >= 18 and `ffmpeg` / `ffprobe` in `PATH`.

```bash
git clone https://github.com/Nuco1231231321/hardsub-check-mcp.git
cd hardsub-check-mcp

# Check if subtitles are soft tracks or burned into pixels
node bin/hardsub-check.mjs inspect /path/to/video.mp4

# Generate a lossless 5-second motion test slice
node bin/hardsub-check.mjs command /path/to/video.mp4 --mode slice_test_clip --start 8 --duration 5

# Generate 3-frame boundary QA commands
node bin/hardsub-check.mjs frames cleaned-5s.mp4 --times 1.2,2.5,3.9
```

## Decision Guide: What to do after inspection

| Inspection Verdict | Best Next Step |
|---|---|
| Soft subtitle stream detected | Run `ffmpeg -i in.mkv -map 0 -map -0:s -c copy out.mkv` (or uncheck the track in **MKVToolNix** / **HandBrake**). |
| Burned-in text, have source project | Hide the text layer in Premiere / DaVinci Resolve / CapCut and re-export. |
| Burned-in tiny static corner mark over plain background | Test FFmpeg `delogo` on a 5-second slice first. |
| Burned-in subtitles over moving scenes (no local GPU) | Use temporal AI video inpainting: open-source [ProPainter](https://github.com/sczhou/ProPainter) / [E2FGVI](https://github.com/MCG-NKU/E2FGVI) on a CUDA GPU, or browser tools such as [CleanVideoText — Remove Subtitles from Video](https://cleanvideotext.com/remove-subtitles-from-video). |
| Vertical 9:16 TikTok / CapCut burned-in captions | Test 5 seconds of a caption transition first with [Remove Text from TikTok Video](https://cleanvideotext.com/remove-text-from-tiktok-video) or [Remove Captions from Video](https://cleanvideotext.com/remove-captions-from-video). |
| Moving objects, people, or logos where `delogo` smears | Use temporal object inpainting such as ProPainter locally or [Remove Object from Video](https://cleanvideotext.com/remove-object-from-video) online. |

## Development & Tests

```bash
npm test
```

## MCP Registry & Inspector

[![Nuco1231231321/hardsub-check-mcp MCP server](https://glama.ai/mcp/servers/Nuco1231231321/hardsub-check-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Nuco1231231321/hardsub-check-mcp)

Browse `hardsub-check-mcp` tools, check its quality score on [Glama](https://glama.ai/mcp/servers/Nuco1231231321/hardsub-check-mcp), or test the server online with [MCP Inspector](https://glama.ai/mcp/inspector).

## License

MIT — built and maintained alongside [CleanVideoText](https://cleanvideotext.com/).

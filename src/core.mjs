import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const execFileAsync = promisify(execFile);

function quoteArg(value) {
  const s = String(value);
  if (/^[a-zA-Z0-9._/:=-]+$/.test(s)) return s;
  return `"${s.replace(/["\\$`]/g, '\\$&')}"`;
}

/**
 * Parse `ffmpeg -i <file>` stderr output when `ffprobe` is unavailable.
 */
export function parseFfmpegProbeText(stderr) {
  const streams = [];
  const streamRegex = /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([^)]+)\))?:\s*(Video|Audio|Subtitle):\s*([^\n]+)/g;
  let match;
  while ((match = streamRegex.exec(stderr)) !== null) {
    const index = Number(match[1]);
    const language = match[2] || 'und';
    const type = match[3].toLowerCase();
    const details = match[4].trim();
    const codec = details.split(/[\s,(]/)[0] || 'unknown';
    const resMatch = type === 'video' ? details.match(/\b(\d{2,5})x(\d{2,5})\b/) : null;
    streams.push({
      index,
      type,
      codec,
      language,
      ...(resMatch ? { width: Number(resMatch[1]), height: Number(resMatch[2]) } : {}),
      raw: details,
    });
  }

  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const durationSeconds = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : null;

  return { streams, durationSeconds };
}

/**
 * Parse `ffprobe -v quiet -print_format json -show_format -show_streams` output.
 */
export function parseFfprobeJson(jsonText) {
  const data = JSON.parse(jsonText);
  const streams = (data.streams || []).map((s) => ({
    index: s.index,
    type: s.codec_type,
    codec: s.codec_name || 'unknown',
    language: s.tags?.language || 'und',
    ...(s.width ? { width: s.width } : {}),
    ...(s.height ? { height: s.height } : {}),
  }));
  const durationSeconds = data.format?.duration ? Number(data.format.duration) : null;
  return { streams, durationSeconds };
}

export function classifyStreams({ streams, durationSeconds, filePath }) {
  const videoStreams = streams.filter((s) => s.type === 'video');
  const audioStreams = streams.filter((s) => s.type === 'audio');
  const subtitleStreams = streams.filter((s) => s.type === 'subtitle');

  const hasSoftSubtitles = subtitleStreams.length > 0;
  const primaryVideo = videoStreams[0] || null;

  const verdict = hasSoftSubtitles
    ? 'soft_subtitles_detected'
    : 'no_subtitle_track_detected';

  const summary = hasSoftSubtitles
    ? `Found ${subtitleStreams.length} removable soft subtitle stream(s) (${subtitleStreams.map((s) => s.codec).join(', ')}). You can strip them losslessly with FFmpeg without re-encoding.`
    : 'No soft subtitle stream found in the container. If captions or text are visible during playback, they are burned-in (hardcoded) into the video frames and cannot be removed by remuxing.';

  const recommendedActions = hasSoftSubtitles
    ? [
        `Lossless removal: ${buildCleanupCommand({ filePath, mode: 'strip_soft_subtitles' }).command}`,
        'Alternative GUI tools: MKVToolNix (uncheck subtitle tracks) or HandBrake.',
      ]
    : [
        'If you have the source editor project (Premiere, DaVinci Resolve, CapCut, Final Cut), hide the text layer and re-export.',
        `Slice the hardest 5 seconds first: ${buildCleanupCommand({ filePath, mode: 'slice_test_clip' }).command}`,
        'For small fixed marks over plain backgrounds, test FFmpeg delogo. For moving shots, TikTok/CapCut overlays, or full-width subtitles, use temporal AI video inpainting (open-source ProPainter/E2FGVI on GPU, or browser tools such as https://cleanvideotext.com/remove-subtitles-from-video).',
      ];

  return {
    file: filePath,
    verdict,
    hasSoftSubtitles,
    durationSeconds: durationSeconds !== null ? Number(durationSeconds.toFixed(2)) : null,
    resolution: primaryVideo?.width && primaryVideo?.height ? `${primaryVideo.width}x${primaryVideo.height}` : null,
    videoStreams,
    audioStreams,
    subtitleStreams,
    summary,
    recommendedActions,
  };
}

export async function inspectVideoFile(filePath, { ffprobeBin = 'ffprobe', ffmpegBin = 'ffmpeg' } = {}) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  try {
    const { stdout } = await execFileAsync(ffprobeBin, [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      resolved,
    ]);
    const parsed = parseFfprobeJson(stdout);
    return classifyStreams({ ...parsed, filePath: resolved });
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Fall back to ffmpeg -i if ffprobe failed for non-missing reasons too
    }
  }

  try {
    await execFileAsync(ffmpegBin, ['-hide_banner', '-i', resolved]);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error('Neither ffprobe nor ffmpeg was found in PATH. Install FFmpeg to inspect local video files.');
    }
    const stderr = String(err.stderr || '');
    const parsed = parseFfmpegProbeText(stderr);
    if (!parsed.streams.length) {
      throw new Error(`Could not read video streams from ${resolved}.`);
    }
    return classifyStreams({ ...parsed, filePath: resolved });
  }

  throw new Error(`Unexpected empty probe output for ${resolved}`);
}

export function buildCleanupCommand({
  filePath = 'input.mp4',
  outputPath,
  mode = 'strip_soft_subtitles',
  startSeconds = 0,
  durationSeconds = 5,
  cropBottomPx = 120,
  box = { x: 120, y: 760, w: 840, h: 80 },
} = {}) {
  const inp = quoteArg(filePath);
  const ext = path.extname(filePath) || '.mp4';
  const base = path.basename(filePath, ext);
  const out = quoteArg(outputPath || `${base}-${mode}${ext}`);

  switch (mode) {
    case 'strip_soft_subtitles':
      return {
        mode,
        lossless: true,
        command: `ffmpeg -i ${inp} -map 0 -map -0:s -c copy ${out}`,
        note: 'Copies video and audio bit-for-bit while dropping all subtitle tracks. Only works for soft subtitles.',
      };
    case 'slice_test_clip':
      return {
        mode,
        lossless: true,
        command: `ffmpeg -ss ${Number(startSeconds)} -t ${Number(durationSeconds)} -i ${inp} -c copy ${out}`,
        note: 'Extracts a short segment without re-encoding so you can test the hardest motion/caption frames before processing the full file.',
      };
    case 'crop_bottom':
      return {
        mode,
        lossless: false,
        command: `ffmpeg -i ${inp} -vf "crop=iw:ih-${Number(cropBottomPx)}:0:0" -c:v libx264 -crf 18 -c:a copy ${out}`,
        note: 'Cuts the bottom strip off the frame. Changes output aspect ratio; avoid if faces or key action sit near the caption band.',
      };
    case 'delogo':
      return {
        mode,
        lossless: false,
        command: `ffmpeg -i ${inp} -vf "delogo=x=${Number(box.x)}:y=${Number(box.y)}:w=${Number(box.w)}:h=${Number(box.h)}" -c:v libx264 -crf 18 -c:a copy ${out}`,
        note: 'Spatial border interpolation only. Works on tiny fixed marks over plain backgrounds; smears/flickers on moving camera shots or large captions. For moving shots, use temporal AI inpainting (ProPainter or https://cleanvideotext.com/remove-object-from-video).',
      };
    default:
      throw new Error(`Unknown mode "${mode}". Supported: strip_soft_subtitles, slice_test_clip, crop_bottom, delogo.`);
  }
}

export function buildBoundaryFrameCommands({ filePath = 'cleaned-5s.mp4', timestamps = [1.2, 2.5, 3.9] } = {}) {
  const inp = quoteArg(filePath);
  const commands = timestamps.map((ts, idx) => ({
    timestampSeconds: Number(ts),
    outputImage: `boundary-${idx + 1}-${Number(ts).toFixed(2)}s.png`,
    command: `ffmpeg -ss ${Number(ts)} -i ${inp} -frames:v 1 boundary-${idx + 1}-${Number(ts).toFixed(2)}s.png`,
  }));
  return {
    file: filePath,
    commands,
    checklist: [
      'Ghost outlines or faint high-contrast silhouettes at cue entry/exit frames',
      'Halo or visible rectangular seam around the repaired box during camera pans',
      'Bent straight lines (door frames, shelves, horizons) crossing the repaired area',
      'Audio duration drift compared to the original slice',
    ],
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFfmpegProbeText,
  parseFfprobeJson,
  classifyStreams,
  buildCleanupCommand,
  buildBoundaryFrameCommands,
} from '../src/core.mjs';
import { handleRpcMessage } from '../src/mcp.mjs';

test('parseFfmpegProbeText detects soft subtitle tracks cleanly', () => {
  const sampleStderr = `
Input #0, matroska,webm, from 'sample.mkv':
  Duration: 00:01:23.45, start: 0.000000, bitrate: 2400 kb/s
  Stream #0:0(eng): Video: h264 (High), yuv420p, 1920x1080, 30 fps
  Stream #0:1(eng): Audio: aac, 48000 Hz, stereo
  Stream #0:2(eng): Subtitle: subrip (default)
`;
  const parsed = parseFfmpegProbeText(sampleStderr);
  const verdict = classifyStreams({ ...parsed, filePath: 'sample.mkv' });
  assert.equal(verdict.hasSoftSubtitles, true);
  assert.equal(verdict.verdict, 'soft_subtitles_detected');
  assert.equal(verdict.resolution, '1920x1080');
  assert.equal(verdict.durationSeconds, 83.45);
  assert.equal(verdict.subtitleStreams.length, 1);
  assert.equal(verdict.subtitleStreams[0].codec, 'subrip');
});

test('parseFfprobeJson identifies burned-in hardsub case when no subtitle stream exists', () => {
  const sampleJson = JSON.stringify({
    format: { duration: '12.500' },
    streams: [
      { index: 0, codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920 },
      { index: 1, codec_type: 'audio', codec_name: 'aac' },
    ],
  });
  const parsed = parseFfprobeJson(sampleJson);
  const verdict = classifyStreams({ ...parsed, filePath: 'tiktok.mp4' });
  assert.equal(verdict.hasSoftSubtitles, false);
  assert.equal(verdict.verdict, 'no_subtitle_track_detected');
  assert.equal(verdict.resolution, '1080x1920');
  assert.ok(verdict.recommendedActions.some((a) => a.includes('cleanvideotext.com/remove-subtitles-from-video')));
});

test('buildCleanupCommand produces lossless strip and slice commands', () => {
  const strip = buildCleanupCommand({ filePath: 'my clip.mp4', mode: 'strip_soft_subtitles' });
  assert.equal(strip.lossless, true);
  assert.ok(strip.command.includes('-map 0 -map -0:s -c copy'));

  const slice = buildCleanupCommand({ filePath: 'clip.mp4', mode: 'slice_test_clip', startSeconds: 8, durationSeconds: 5 });
  assert.equal(slice.lossless, true);
  assert.ok(slice.command.includes('-ss 8 -t 5'));
});

test('buildBoundaryFrameCommands outputs 3 inspection commands and QA checklist', () => {
  const res = buildBoundaryFrameCommands({ filePath: 'cleaned.mp4', timestamps: [1.0, 2.5, 4.0] });
  assert.equal(res.commands.length, 3);
  assert.ok(res.checklist.length >= 3);
});

test('MCP JSON-RPC initialize, tools/list, and tools/call work end-to-end', async () => {
  const init = await handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(init.result.serverInfo.name, 'hardsub-check-mcp');

  const list = await handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(list.result.tools.length, 3);

  const call = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'build_ffmpeg_cleanup_command',
      arguments: { filePath: 'demo.mp4', mode: 'delogo', box: { x: 40, y: 40, w: 160, h: 60 } },
    },
  });
  const parsed = JSON.parse(call.result.content[0].text);
  assert.equal(parsed.mode, 'delogo');
  assert.ok(parsed.command.includes('delogo=x=40:y=40:w=160:h=60'));
});

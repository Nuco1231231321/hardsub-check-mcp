#!/usr/bin/env node
import {
  inspectVideoFile,
  buildCleanupCommand,
  buildBoundaryFrameCommands,
} from '../src/core.mjs';
import { startMcpStdioServer } from '../src/mcp.mjs';

const args = process.argv.slice(2);

if (args.includes('--mcp') || args.length === 0) {
  startMcpStdioServer();
} else {
  const [cmd, target, ...rest] = args;

  const getFlag = (name, fallback) => {
    const idx = rest.indexOf(`--${name}`);
    if (idx !== -1 && rest[idx + 1] !== undefined) return rest[idx + 1];
    return fallback;
  };

  try {
    if (cmd === 'inspect') {
      if (!target) throw new Error('Usage: hardsub-check inspect <video-file>');
      const result = await inspectVideoFile(target);
      console.log(JSON.stringify(result, null, 2));
    } else if (cmd === 'command') {
      if (!target) throw new Error('Usage: hardsub-check command <video-file> --mode strip_soft_subtitles|slice_test_clip|crop_bottom|delogo');
      const mode = getFlag('mode', 'strip_soft_subtitles');
      const startSeconds = Number(getFlag('start', 0));
      const durationSeconds = Number(getFlag('duration', 5));
      const cropBottomPx = Number(getFlag('crop', 120));
      const result = buildCleanupCommand({ filePath: target, mode, startSeconds, durationSeconds, cropBottomPx });
      console.log(JSON.stringify(result, null, 2));
    } else if (cmd === 'frames') {
      if (!target) throw new Error('Usage: hardsub-check frames <video-file> --times 1.2,2.5,3.9');
      const timesRaw = getFlag('times', '1.2,2.5,3.9');
      const timestamps = timesRaw.split(',').map((t) => Number(t.trim())).filter(Number.isFinite);
      const result = buildBoundaryFrameCommands({ filePath: target, timestamps });
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error('Usage:');
      console.error('  hardsub-check --mcp                                 Start MCP stdio server');
      console.error('  hardsub-check inspect <video-file>                  Check soft vs burned-in subtitles');
      console.error('  hardsub-check command <video-file> --mode <mode>    Build FFmpeg cleanup command');
      console.error('  hardsub-check frames <video-file> --times 1.2,2.5   Build 3-frame QA commands');
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

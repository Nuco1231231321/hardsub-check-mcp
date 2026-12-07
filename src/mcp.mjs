import readline from 'node:readline';
import {
  inspectVideoFile,
  buildCleanupCommand,
  buildBoundaryFrameCommands,
} from './core.mjs';

export const SERVER_INFO = {
  name: 'hardsub-check-mcp',
  version: '1.0.0',
};

export const TOOLS = [
  {
    name: 'inspect_video_subtitles',
    description:
      'Inspect a local video file with ffprobe/ffmpeg to determine whether visible subtitles are removable soft tracks or burned-in hardsubs, returning stream metadata and actionable next steps.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Path to the local video file (MP4, MOV, MKV, WebM, etc.).',
        },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'build_ffmpeg_cleanup_command',
    description:
      'Generate exact, safe FFmpeg commands for stripping soft subtitle tracks losslessly, slicing a 5-second motion test clip, cropping a bottom caption band, or applying delogo to a fixed box.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Input video file path.' },
        outputPath: { type: 'string', description: 'Optional output file path.' },
        mode: {
          type: 'string',
          enum: ['strip_soft_subtitles', 'slice_test_clip', 'crop_bottom', 'delogo'],
          description: 'Cleanup or diagnostic command mode.',
        },
        startSeconds: { type: 'number', description: 'Start timestamp for slice_test_clip (default 0).' },
        durationSeconds: { type: 'number', description: 'Duration for slice_test_clip (default 5).' },
        cropBottomPx: { type: 'number', description: 'Pixels to crop from bottom for crop_bottom (default 120).' },
        box: {
          type: 'object',
          description: 'Static rectangle for delogo.',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            w: { type: 'number' },
            h: { type: 'number' },
          },
        },
      },
      required: ['filePath', 'mode'],
    },
  },
  {
    name: 'build_boundary_frame_checks',
    description:
      'Generate FFmpeg frame-extraction commands and a QA checklist to inspect caption cue transitions (before, mid-motion, after) before committing to cleaning a full video.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to the cleaned test clip.' },
        timestamps: {
          type: 'array',
          items: { type: 'number' },
          description: 'Timestamps in seconds to extract PNG frames (default [1.2, 2.5, 3.9]).',
        },
      },
      required: ['filePath'],
    },
  },
];

export async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  // Notifications have no id and require no response
  if (id === undefined || id === null) return null;

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }

    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments || {};
      let payload;

      if (name === 'inspect_video_subtitles') {
        payload = await inspectVideoFile(args.filePath);
      } else if (name === 'build_ffmpeg_cleanup_command') {
        payload = buildCleanupCommand(args);
      } else if (name === 'build_boundary_frame_checks') {
        payload = buildBoundaryFrameCommands(args);
      } else {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown tool: ${name}` },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [{ type: 'text', text: String(err?.message || err) }],
      },
    };
  }
}

export function startMcpStdioServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const response = await handleRpcMessage(msg);
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `Parse error: ${err.message}` },
        })}\n`,
      );
    }
  });
}

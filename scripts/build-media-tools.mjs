// Builds PixB's own ffmpeg/ffprobe for this machine into .local/tools/<platform>/, with the same
// recipe as the app image (docker/build-video-tools.sh), so local previews behave like production.
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { mediaToolsDir } from './media-tools-path.mjs';

const targets = {
  win32: ['-f', 'docker/media-tools.Dockerfile', '--target', 'win64'],
  linux: ['--target', 'media-tools-export'],
};
const args = targets[process.platform];
if (!args || process.arch !== 'x64') {
  console.error(
    `No media tools build for ${process.platform}-${process.arch}; dev keeps ffmpeg-static.`,
  );
  process.exit(1);
}
const dest = mediaToolsDir();
const staging = `${dest}.partial`;
rmSync(staging, { recursive: true, force: true });
const build = spawnSync(
  'docker',
  ['build', ...args, '--output', `type=local,dest=${staging}`, '.'],
  { stdio: 'inherit', shell: false },
);
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const ffmpeg = resolve(staging, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
if (!existsSync(ffmpeg)) throw new Error(`Build produced no ${ffmpeg}`);
const check = spawnSync(process.execPath, ['docker/media-tools.js', ffmpeg], { stdio: 'inherit' });
if (check.status !== 0) process.exit(check.status ?? 1);

// Replace the previous copy only once the new one is complete and checked.
rmSync(dest, { recursive: true, force: true });
renameSync(staging, dest);
console.log(`Media tools ready in ${dest}`);

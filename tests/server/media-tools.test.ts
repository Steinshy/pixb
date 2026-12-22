import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  REQUIRED,
  parseList,
  parseProtocols,
  missingFeatures,
} = require('../../docker/media-tools.js');

// Abridged real FFmpeg 9.1 listings.
const ENCODERS = `Encoders:
 V..... = Video
 ------
 V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)
 VF...D png                  PNG (Portable Network Graphics) image
 A....D aac                  AAC (Advanced Audio Coding)
`;
const MUXERS = `Formats:
 D. = Demuxing supported
 .E = Muxing supported
 ---
  E  image2          image2 sequence
  E  mp4             MP4 (MPEG-4 Part 14)
`;

function complete() {
  return Object.fromEntries(
    Object.entries(REQUIRED as Record<string, string[]>).map(([kind, names]) => [
      kind,
      new Set(names),
    ]),
  );
}

describe('media tools capability check', () => {
  it('reads names from FFmpeg listings, skipping the legend', () => {
    expect([...parseList(ENCODERS)]).toEqual(['libx264', 'png', 'aac']);
    expect([...parseList(MUXERS.replace(/\n/g, '\r\n'))]).toEqual(['image2', 'mp4']);
  });

  it('reads the output protocols, which the progress pipe needs, not the input ones', () => {
    const listing =
      'Supported file protocols:\r\nInput:\r\n  file\r\n  pipe\r\nOutput:\r\n  file\r\n';
    expect([...parseProtocols(listing)]).toEqual(['file']);
    expect([...parseProtocols('')]).toEqual([]);
    const listings = complete();
    listings.protocols = parseProtocols(listing);
    expect(missingFeatures(listings, '--enable-gpl --disable-network --disable-avdevice')).toEqual([
      'protocols:pipe',
    ]);
  });

  it('passes a build with every required feature and hardening flag', () => {
    expect(
      missingFeatures(complete(), '--enable-gpl --disable-network --disable-avdevice'),
    ).toEqual([]);
  });

  it('names each missing feature and configure flag', () => {
    const listings = complete();
    listings.filters.delete('xstack');
    listings.encoders.delete('libx264');
    delete listings.muxers;
    expect(missingFeatures(listings, '--enable-gpl')).toEqual([
      'encoders:libx264',
      'muxers:image2',
      'muxers:mp4',
      'filters:xstack',
      'configure:--disable-network',
      'configure:--disable-avdevice',
    ]);
  });
});

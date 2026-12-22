// Turns HDR video into the SDR picture browsers and posters show.

export type VideoColor = {
  color_transfer?: string;
  side_data_list?: { dv_profile?: number }[];
};

// HDR transfers phones record: HLG (iPhone, Dolby Vision 8.4) and PQ (HDR10).
const HDR_TRANSFERS = new Set(['arib-std-b67', 'smpte2084']);

// From linear light with HDR reference white (203 nits, BT.2408): BT.709 primaries, then mobius:
// linear up to half the range, above which highlights roll off smoothly. The result is an SDR
// frame with its real colors and brightness instead of the grey, washed-out HDR signal Sharp
// would read as SDR. Measured on HLG clips of known colors (mean difference per channel, 0-255):
// a photo 6.5 (untonemapped saturation drops 31%), flat test colors 3.6 (untonemapped 19.4).
// Hable at npl=100 lost a stop of brightness; mobius' default transition (0.3) dulled midtones.
const LINEAR_TO_SDR =
  'zscale=p=bt709,tonemap=tonemap=mobius:param=0.5:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
const HDR_TO_SDR = `zscale=t=linear:npl=203,format=gbrpf32le,${LINEAR_TO_SDR}`;

// Dolby Vision profile 5 (streaming films) has no ordinary HDR picture: its planes are Dolby's
// IPT, read as YUV they come out green and purple, and nothing in the stream's color tags says so.
// The planes are relabelled G=I, B=P, R=T, the first matrix turns them into PQ-coded LMS (alpha,
// always 1, carries the chroma offset), and the second turns linear LMS into BT.2020 RGB. It is
// split in two because a coefficient may not exceed 2. Dolby's per-scene metadata is not applied.
// Measured against the HDR10 version of the same film: 6.5 per channel, 48 without this.
const DOLBY_5_TO_SDR = [
  'format=yuv444p10le',
  'mergeplanes=map0p=0:map1p=1:map2p=2:format=gbrp10le',
  'format=gbrapf32le',
  'colorchannelmixer=rr=0.20520:rg=1:rb=0.09753:ra=-0.15151' +
    ':gr=0.13318:gg=1:gb=-0.11389:ga=-0.00965' +
    ':br=-0.67688:bg=1:bb=0.03259:ba=0.32246',
  'format=gbrpf32le',
  'setparams=range=pc:colorspace=gbr:color_primaries=bt2020:color_trc=smpte2084',
  'zscale=t=linear:npl=203',
  'colorchannelmixer=rr=1.61938:rg=-1.16278:rb=0.04337' +
    ':gr=-0.35966:gg=0.93912:gb=-0.07950' +
    ':br=-0.00142:bg=-0.03579:bb=0.53725',
  'colorchannelmixer=rr=2:gg=2:bb=2',
  LINEAR_TO_SDR,
].join(',');

/** The FFmpeg filters that turn this video stream into SDR; null when it already is. */
export function toSdrFilter(stream: VideoColor): string | null {
  if (stream.side_data_list?.some((data) => data.dv_profile === 5)) return DOLBY_5_TO_SDR;
  return HDR_TRANSFERS.has(stream.color_transfer ?? '') ? HDR_TO_SDR : null;
}

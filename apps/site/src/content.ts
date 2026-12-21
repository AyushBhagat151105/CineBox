export type PrintStatus = "live" | "dead";

export type Release = {
  file: string;
  badges: string[];
  size: string;
  status: PrintStatus;
};

export type Print = {
  id: string;
  title: string;
  meta: string;
  still: string;
  alt: string;
  releases: Release[];
};

export const PRINTS: Print[] = [
  {
    id: "dune",
    title: "Dune: Part Two",
    meta: "2024 · 2h 46m · IMDb 8.6",
    still: "/assets/stills/dunes-2400.webp",
    alt: "Warm desert dunes at golden hour",
    releases: [
      {
        file: "Dune.Part.Two.2024.2160p.IMAX.Hybrid.DV.HDR10Plus.Atmos.TrueHD.7.1.DUAL-4KHDHub",
        badges: ["4K UHD", "HDR10+", "Atmos 7.1"],
        size: "26.31 GB",
        status: "live",
      },
      {
        file: "Dune.Part.Two.2024.2160p.WEB-DL.HEVC.10Bit.DDP5.1.Hindi.English-HDHub4u",
        badges: ["4K UHD", "HDR10", "DDP 5.1"],
        size: "14.20 GB",
        status: "dead",
      },
      {
        file: "Dune.Part.Two.2024.1080p.BluRay.x265.10Bit.DTS-HD.MA.5.1.Multi-4KHDHub",
        badges: ["1080p", "DTS-HD MA", "x265"],
        size: "6.84 GB",
        status: "live",
      },
      {
        file: "Dune.Part.Two.2024.720p.HEVC.AAC.Hindi.English-HDHub4u",
        badges: ["720p", "AAC 2.0"],
        size: "1.92 GB",
        status: "dead",
      },
    ],
  },
  {
    id: "interstellar",
    title: "Interstellar",
    meta: "2014 · 2h 49m · IMDb 8.7",
    still: "/assets/stills/nebula-1600.webp",
    alt: "Fires of the Flame Nebula in deep space",
    releases: [
      {
        file: "Interstellar.2014.2160p.UHD.BluRay.REMUX.HDR.DTS-HD.MA.5.1-4KHDHub",
        badges: ["4K UHD", "HDR10", "DTS-HD MA"],
        size: "72.44 GB",
        status: "live",
      },
      {
        file: "Interstellar.2014.2160p.WEB-DL.DDP5.1.HDR.Hindi.English-HDHub4u",
        badges: ["4K UHD", "DDP 5.1"],
        size: "21.08 GB",
        status: "dead",
      },
      {
        file: "Interstellar.2014.1080p.BluRay.x264.DTS.5.1-4KHDHub",
        badges: ["1080p", "DTS 5.1", "x264"],
        size: "12.74 GB",
        status: "live",
      },
    ],
  },
  {
    id: "metropolis",
    title: "Metropolis",
    meta: "1927 · 2h 33m · IMDb 8.3",
    still: "/assets/stills/metropolis-1600.webp",
    alt: "Expressionist silent-film still from Metropolis",
    releases: [
      {
        file: "Metropolis.1927.Restored.1080p.BluRay.x265.FLAC.2.0.Archive",
        badges: ["1080p", "Restored", "FLAC 2.0"],
        size: "4.20 GB",
        status: "live",
      },
      {
        file: "Metropolis.1927.720p.DVDRip.AAC-Archive",
        badges: ["720p", "AAC 2.0"],
        size: "1.36 GB",
        status: "live",
      },
      {
        file: "Metropolis.1927.1080p.Upscale.HEVC-HDHub4u",
        badges: ["1080p", "HEVC"],
        size: "3.08 GB",
        status: "dead",
      },
    ],
  },
];

export const RELEASE_FALLBACK = {
  version: "v2.3.1",
  sizeMb: 65,
  apkName: "CineBox-v2.3.1.apk",
  downloadUrl:
    "https://github.com/AyushBhagat151105/CineBox/releases/download/v2.3.1/CineBox-v2.3.1.apk",
};

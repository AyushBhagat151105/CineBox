export type GithubRelease = {
  tag_name: string;
  draft?: boolean;
  prerelease?: boolean;
  assets: Array<{ name: string; size: number; browser_download_url: string }>;
};

const formats = [
  ['Windows EXE', '.exe'], ['AppImage', '.AppImage'], ['DEB', '.deb'], ['RPM', '.rpm'], ['SHA-256', 'SHA256SUMS'],
];

export function desktopDownloads(releases: GithubRelease[]) {
  for (const release of releases) {
    if (release.draft) continue;
    const isUnified = /^v\d+\.\d+\.\d+$/.test(release.tag_name);
    const isLegacy = release.prerelease && release.tag_name.startsWith('desktop-v');
    if (!isUnified && !isLegacy) continue;
    const links = formats.flatMap(([label, suffix]) => {
      const asset = release.assets.find(file => file.name.endsWith(suffix) && file.size > 0);
      return asset?.browser_download_url.startsWith('https://github.com/')
        ? [{ label, href: asset.browser_download_url }] : [];
    });
    if (links.length === formats.length) return links;
  }
  return [];
}

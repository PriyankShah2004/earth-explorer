const CHANGELOG_URL = 'https://github.com/PriyankShah2004/earth-explorer/blob/main/CHANGELOG.md'

/** Small version label in the bottom-right corner; links to the release notes. */
export function VersionBadge() {
  return (
    <a className="version-badge" href={CHANGELOG_URL} target="_blank" rel="noreferrer" title="What's new">
      v{__APP_VERSION__}
    </a>
  )
}

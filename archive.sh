#!/usr/bin/env bash
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
repo_name="$(basename "$repo_root")"
archive="$(dirname "$repo_root")/${repo_name}.tar.gz"

cd "$repo_root"

# Expose every remote branch as a local branch, keeping the full history.
while read -r ref sha; do
	[[ "$ref" = */HEAD ]] && continue
	branch="${ref#refs/remotes/}"
	branch="${branch#*/}"
	git update-ref "refs/heads/$branch" "$sha"
done < <(git for-each-ref --format='%(refname) %(objectname)' refs/remotes/)

git pack-refs --all
git fsck --no-progress

branch_count="$(git for-each-ref --format='%(refname)' refs/heads | wc -l)"
echo "Local branches: $branch_count"

cd "$(dirname "$repo_root")"
tar -czf "$archive" "$repo_name"
echo "Archive: $archive"

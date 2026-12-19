# Publishing

How to release a new version of `@opendox/editor` to npm. You need push access to `main`; you
don't need an npm account or token.

**Raising the version on `main` is the release.** GitHub does the rest. A published version
number can never be used again, so only raise it when you want the release to go out.

## Release the editor

1. Get the changes you want to release onto `main`, and check that CI is green.

2. From the repo root, on an up-to-date `main`, raise the version:

   ```
   git pull
   npm version patch --no-git-tag-version -w @opendox/editor
   ```

   This updates `packages/editor/package.json` and `package-lock.json`. Use `minor` instead of
   `patch` when needed:

   | Change | Use | Example |
   |---|---|---|
   | Fixes and additions that break nothing | `patch` | 0.2.4 → 0.2.5 |
   | Anything that can break an app using the package | `minor` | 0.2.4 → 0.3.0 |

   While the version starts with `0.`, apps that depend on `^0.2.4` get 0.2.5 when they update,
   but not 0.3.0.

3. Commit and push, with the version and what changed in the message:

   ```
   git add packages/editor/package.json package-lock.json
   git commit -m "0.2.5: what changed"
   git push origin main
   ```

4. Watch it on the [Actions page](https://github.com/Boca77/OpenWebDox/actions). Two runs follow
   each other, about six minutes in all:
   - **ci** runs every test. If it fails, nothing is published.
   - **editor release** builds the package, installs it in an empty folder, runs it in Chrome and
     publishes it.

5. Check that it arrived. npm can take several minutes to show a new version after the run ends:

   ```
   npm view @opendox/editor version --prefer-online
   npm run check:package -- --from-npm=0.2.5
   ```

   The second command downloads the published package and tries it in Chrome.

A push that doesn't raise the version publishes nothing.

## If something goes wrong

| What you see | What to do |
|---|---|
| **ci** failed | Fix it and push. Keep the same version: it hasn't been used. |
| **editor release** failed before its Publish step | Fix it and push, with the same version. If it was a passing problem (network, GitHub), choose "Re-run failed jobs" on the run instead. |
| The Publish step failed with a sign-in or permission error | Check the trusted publisher settings below, then re-run the failed jobs. |
| **editor release** was skipped | CI didn't pass, or a newer commit reached `main` meanwhile. The newer commit's own run publishes the version. |
| The run passed but npm shows the old version | Wait a few minutes. The Publish step's log ends with `+ @opendox/editor@<version>` if npm accepted it. |
| A bad version is out | Fix it and release the next version. An npm maintainer can also warn people off the bad one: `npm deprecate @opendox/editor@0.2.5 "Use 0.2.6"`. |

## How npm trusts GitHub

There is no npm token. npm accepts the package because it comes from this repository and this
workflow ("trusted publishing"). It is set on the package's
[settings page](https://www.npmjs.com/package/@opendox/editor/access), under Trusted Publisher:

| Field | Value |
|---|---|
| Publisher | GitHub Actions |
| Organization or user | `Boca77` |
| Repository | `OpenWebDox` |
| Workflow filename | `editor-release.yml` |
| Environment name | empty |
| Allowed actions | `npm publish` |

**Renaming the workflow file or moving the repository breaks publishing** until these match again.
The fields can't be edited: delete the connection and create a new one. npm then asks for one
publish within about two days to confirm it.

## Publish by hand

Only if GitHub can't do it. You need to be a maintainer of the package on npm, with two-factor
sign-in. Build tools are listed in the [README](../README.md). Raise the version first (step 2
above), then run this in a normal terminal window, because npm asks you to approve in the browser:

```
npm ci
npm run build
npm run check:package
npm login
cd packages/editor
npm publish --access public
```

Then push the version change. GitHub sees that the version is already on npm and doesn't publish
it again.

## Release the sync server

The server isn't on npm. Pushing a `server-v*` tag builds it for Linux, macOS and Windows and
attaches the downloads to a [GitHub release](https://github.com/Boca77/OpenWebDox/releases). Use
the version in the root `Cargo.toml`:

```
git tag server-v0.1.0
git push origin server-v0.1.0
```

No server release has been made yet (December 2026), so watch the first run closely.

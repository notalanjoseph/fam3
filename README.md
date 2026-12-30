# fam3

A family tree manager for one person, run entirely in the browser.

## Development

Requires Node 22.18 or later and pnpm.

```sh
pnpm install
pnpm check   # type checking and tests
pnpm start   # build, then open http://localhost:4173
```

## Publishing

`.github/workflows/deploy.yml` checks, builds and publishes the app on every push to `main`. Before the first push, open the repo's Settings, then Pages, and set the source to **GitHub Actions**.

## Design

- **Hosting:** a static site on GitHub Pages, with no server. This repo holds only code.
- **Data:** `family.json`, any further trees in `trees/<name>.json`, and `photos/` live in a separate private repo, edited through GitHub's API.
- **Access:** a fine-grained token limited to the data repo, with "Contents: read and write". It is pasted once per device and must never appear in this repo.
- **Shared storage:** every site under the same `github.io` account can read this app's browser storage, including the token. Only publish trusted sites there.
- **Several trees:** each is an independent file, named after the tree, with its own draft and conflict check. Trees are deleted on GitHub, not in the app.
- **Saving:** edits are a local draft until saved as one commit. A save never overwrites changes made on another device.
- **Photos:** shrunk to 640 pixels, stripped of hidden details such as location, and saved in the same commit as the tree. Replaced photos stay in the data repo.
- **Private fields:** hidden behind a "show private" switch. This is visual only, since the values are readable in the data repo.
- **Offline:** the published app and the last loaded tree open without a connection. Photos seen before are kept too. Saving needs a connection.
- **Themes:** Rococo (the default, light only) and Classic (light or dark). The choice is kept on the device. A theme has its own colours, card size and line drawing, listed in `src/ui/theme.ts`.
- **Branch colours:** in Rococo, colours show the starting person's own family, each parent's side and the partner's family. The Key names them.
- **Dependencies:** Preact is the only planned runtime package. TypeScript and the Node types are used for development only.
- **Sample data:** always fictional.

### Artwork

The Rococo ornaments are drawn by `scripts/ornaments.ts` during the build. Everything is served from this site.

- `static/rococo/ceiling.webp` is cut from Robert Adam's 1772 design for the saloon ceiling at Headfort House, Yale Center for British Art, B1975.2.797. It is CC0, from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Robert_Adam_-_Headfort_House,_Ireland,_Saloon_Ceiling_-_B1975.2.797_-_Yale_Center_for_British_Art.jpg).
- The Cormorant Garamond font is under the SIL Open Font License, included beside the font files.

### Data model

- Only a display name is required. Dates may be partial, approximate or a range.
- Parent links have a type: biological, adoptive, step, guardian or unknown. Partnerships are separate records.
- A new partner also becomes a parent of children who have no second parent, unless unticked in the form.
- A living person's full birth date and adoption links start as private.
- Impossible facts are errors and block an edit. Unusual facts are warnings.
- `formatVersion` must increase whenever the stored shape changes. Older apps refuse to open newer data.

### Relationship finder

`findRelationships(tree, from, to)` says what `to` is to `from`, closest first, with the connecting path.

- "Half" is used only when both people have two known birth parents and share one.
- A parent's current or widowed partner counts as a step-parent. A former partner does not, unless recorded as one.
- In-law terms need a marriage. Otherwise the path is described, as in "partner's mother".

## Progress

- [x] 1. Data model, validation and relationship finder
- [x] 2. GitHub loading and saving, with the conflict check
- [x] 3. Editing and focused view
- [x] 4. Photos and private fields
- [x] 5. Full tree view, offline viewing and deployment

Later: GEDCOM, multiple editors, galleries, reminders, sources and translation.

# orgonization
A knowledge management engine written in go for automated templating using Markdown.

Orgonization uses the concepts of DirectiveTriggers and DirectiveActions to detect circumstances where notes must be managed and to respond with various actions to update the notes.

## The UI

A small web viewer for the notes: a file tree with a filter, rendered markdown (relative links between notes navigate in the page), an editor (Save, or Ctrl/Cmd+S; a save is refused if the file changed on disk since it was loaded), new notes, and an **Activity over time** view (notes modified per day, raw input captured per day). It uses only the Go standard library and relative URLs, so it works at any base path.

The UI and the file operations (the agent) are fully independent: neither imports or waits on the other, and the UI only reads and writes the notes directory like any other editor.

```sh
orgonization agent                        # file operations only (the default)
orgonization agent -ui                    # both ($ORGONIZATION_UI=true)
orgonization agent -ui -no-agent          # the UI only ($ORGONIZATION_AGENT=false)
orgonization ui [-dir ~/notes] [-port N]  # the UI only
```

The UI port is `-ui-port` / `$ORGONIZATION_UI_PORT`, default **8197** (chosen to stay clear of the other apps in the ecosystem). The notes directory is `-dir` / `$ORGONIZATION_DIR`, default `~/notes`. Only `.md`, `.markdown` and `.txt` files outside hidden directories are shown or editable. The UI has no authentication: run it where only you can reach it.

**Mind maps.** A fenced block tagged `orgo-mmap` in a note is rendered as a generated image; click it to open the viewer/editor. The block holds YAML: a `root` node with `text`, optional `id`, optional `children` (a list of nodes, or bare strings) and optional `links` (dotted lines to non-child nodes, by `id` or exact text). Saving rewrites the block in the note.

**Move.** The Move button renames a note or moves it to another folder (`POST /api/move?from=&to=`). Links to it from other notes, and the relative links inside it, are rewritten; links in fenced code blocks and external links are left alone.

The managed-app instrumentation ([orgonization-ufa-management](https://github.com/je-sidestuff/orgonization-ufa-management)) turns the UI on by default.

// Replaces a file's text through a temporary file beside it and a rename: a full disk or a crash leaves the old text,
// never half of the new one. A link stays a link: the file it points to is replaced. The file keeps its mode.
import fs from "node:fs";
import path from "node:path";

/** The file behind `file`, following links also when the last one points to nothing yet. */
function target(file) {
  for (let i = 0; i < 40; i++) {
    let to;
    try { to = fs.readlinkSync(file); } catch { return file; }   // no link, or nothing there
    file = path.resolve(fs.realpathSync(path.dirname(file)), to);
  }
  throw new Error(`too many links: ${file}`);
}

export function replaceFile(file, text) {
  const real = target(file), tmp = path.join(path.dirname(real), `.${path.basename(real)}.${process.pid}.tmp`);
  let mode = null;
  try { mode = fs.statSync(real).mode & 0o777; } catch { /* a new file */ }
  try {
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, text, { flag: "wx", ...(mode == null ? {} : { mode }) });
    if (mode != null) fs.chmodSync(tmp, mode);   // the umask may have taken some of it
    fs.renameSync(tmp, real);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* the first error tells more */ }
    throw e;
  }
}

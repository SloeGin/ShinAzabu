/** Quote one word for sh: kept bare when it is plain, else single-quoted. */
export const shellQuote = (s) => (s === "" ? "''" : /^[A-Za-z0-9_@%+=:,.-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// The welcome tour's request: the tour's agents answer posts / reply from its script, its asks are approved here, and
// every op reaches the tour after it resolved (the world already holds what the wrapped fakeOps added).

/** tourOps(request, tour) → a request(op, args) with the same interface. */
export function tourOps(request, tour) {
  const answer = async (op, args) => {
    if (op === "posts" || op === "reply") {
      const posts = tour.posts(args.address);
      if (posts) {
        if (op === "posts") return posts;
        const done = posts.find((p) => p.kind === "done");   // newest first
        return done ? { markdown: done.markdown, source: "transcript" } : { markdown: "", source: "screen" };
      }
    }
    if (op === "approve") {
      const e = tour.ask(args.address);
      if (e?.askId && e.askId === args.askId) return { ok: true, key: String(args.want) };
    }
    return request(op, args);
  };
  return async (op, args = {}) => {
    const result = await answer(op, args);
    tour.on({ type: "op", op, args, result });
    return result;
  };
}

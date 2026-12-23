/**
 * The core answers one connection's requests one after another, so a request to an ssh machine that went silent (up to
 * 45 s) holds back everything behind it. Each machine's requests therefore go over a connection of their own, opened
 * on first use; everything local stays on `main`. Has only call(): what the services need of a CoreClient.
 */
export class CoreLines {
  /** main: the local CoreClient (its owner starts it); make() → a new, unstarted CoreClient for one machine. */
  constructor({ main, make }) {
    this.main = main; this.make = make;
    this.lines = new Map();   // machine → Promise<started CoreClient>
  }

  async call(method, params = {}, opts) {
    const machine = params.on || machineOf(params.terminal);
    const client = machine && this.main.established ? await this.#line(machine) : this.main;
    return client.call(method, params, opts);
  }

  #line(machine) {
    let line = this.lines.get(machine);
    if (!line) {
      const client = this.make();
      line = client.start().then(() => client, (e) => { this.lines.delete(machine); client.stop(); throw e; });
      this.lines.set(machine, line);
    }
    return line;   // once started, a CoreClient reconnects by itself
  }

  stop() {
    for (const line of this.lines.values()) line.then((c) => c.stop(), () => {});
    this.lines.clear();
  }
}

const machineOf = (address) => {
  const i = typeof address === "string" ? address.indexOf("/") : -1;
  return i > 0 ? address.slice(0, i) : null;
};

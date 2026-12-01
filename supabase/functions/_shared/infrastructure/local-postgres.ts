// Local CLI driver only. No password, network connection string, or external dependency.
export class LocalPostgres {
  private checked?: Promise<void>;
  constructor(readonly database = "postgres") {
    if (database !== "postgres" && !/^ap_crm_s08_[0-9a-f]+$/.test(database)) {
      throw new Error("Unsupported local database");
    }
  }
  private async docker(args: string[], input?: string) {
    const child = new Deno.Command("docker", {
      args,
      stdin: input === undefined ? "null" : "piped",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
    if (input !== undefined) {
      const writer = child.stdin.getWriter();
      await writer.write(new TextEncoder().encode(input));
      await writer.close();
    }
    const result = await child.output();
    if (!result.success) throw new Error("Local PostgreSQL command failed; details withheld");
    return new TextDecoder().decode(result.stdout).trim();
  }
  private async check() {
    const endpoint = JSON.parse(
      await this.docker(["context", "inspect", "--format", "{{json .Endpoints.docker.Host}}"]),
    );
    const local = (value: string) =>
      /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\/\//.test(value);
    const host = Deno.env.get("DOCKER_HOST");
    if (!local(endpoint) || (!Deno.env.get("DOCKER_CONTEXT") && host && !local(host))) {
      throw new Error("Local Docker context required");
    }
  }
  query = async (sql: string): Promise<string> => {
    await (this.checked ??= this.check());
    return this.docker([
      "exec",
      "-i",
      "supabase_db_ap-crm",
      "psql",
      "-X",
      "-q",
      "-A",
      "-t",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      this.database,
      "-f",
      "/dev/stdin",
    ], sql);
  };
}

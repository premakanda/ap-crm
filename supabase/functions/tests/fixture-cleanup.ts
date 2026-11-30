// Register cleanup by preallocated fixture IDs before starting any writes.
// Attempt every step in dependency order, even after setup or deletion failures.
export interface CleanupStep {
  name: string;
  run(): PromiseLike<{ error: unknown }>;
}

export async function withFixtureCleanup(
  run: () => Promise<void>,
  steps: CleanupStep[],
): Promise<void> {
  const errors: unknown[] = [];
  try {
    await run();
  } catch (error) {
    errors.push(error);
  } finally {
    for (const step of steps) {
      try {
        const result = await step.run();
        if (result.error) errors.push(new Error(`Fixture cleanup failed: ${step.name}`));
      } catch {
        // SDK errors can contain request details: report only the static step name.
        errors.push(new Error(`Fixture cleanup failed: ${step.name}`));
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, "Integration test or fixture cleanup failed");
}

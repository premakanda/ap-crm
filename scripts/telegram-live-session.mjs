// No I/O on import: the live operator and offline fault-injection tests share this lifecycle.
export async function withLiveStaffCleanup({ state, persist, run, logout, disable }) {
  let token
  let result
  const errors = []
  delete state.authLogoutSkipped
  state.temporaryAuthSessionRevoked = false
  try {
    result = await run({ captureToken: value => {
      if (typeof value === 'string' && value) token = value
    } })
  } catch (error) {
    errors.push(error)
  } finally {
    // These attempts are independent of one another and of state-file persistence.
    if (token) {
      try {
        await logout(token)
        state.temporaryAuthSessionRevoked = true
      } catch {
        state.temporaryAuthSessionRevoked = false
        errors.push(new Error('Temporary session logout failed; details withheld'))
      }
    } else {
      state.authLogoutSkipped = 'no_token_received'
    }
    if (state.liveStaffId && (state.liveStaffCreated || state.liveStaffCreationAttempted)) {
      try {
        const status = await disable(state.liveStaffId)
        if (!['disabled', 'absent'].includes(status)) throw new Error()
        state.liveStaffDisabled = status === 'disabled'
        state.liveStaffAbsent = status === 'absent'
      } catch {
        state.liveStaffDisabled = false
        errors.push(new Error('Owned test employee disable failed; details withheld'))
      }
    }
    try { await persist() } catch {
      errors.push(new Error('Live cleanup state persistence failed; details withheld'))
    }
  }
  if (errors.length) throw new AggregateError(errors, 'Live operation or cleanup failed; details withheld')
  return result
}

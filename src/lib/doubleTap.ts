// Buttons that ask first ("Delete?") and act on the second tap: a double tap
// would go through both at once. The question calls asked(); the action is
// skipped while tooSoon().
let at = 0;

export function asked() {
  at = Date.now();
}

export function tooSoon(): boolean {
  return Date.now() - at < 600;
}

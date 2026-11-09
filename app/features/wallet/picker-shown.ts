/**
 * Purpose: when the "Connect a wallet" list is on screen. It is the browser's modal <dialog> (components/ui/dialog.tsx),
 *          which sits in the top layer, above every z-index, and leaves the rest of the page inert. A wallet's own
 *          prompt is added to the page outside it (the Mobile Wallet Adapter's "Allow connections to your wallet" with
 *          its "Continue to Allow" button, a wallet's window or frame), so with the list open that prompt was hidden
 *          behind it and could not be tapped (a Seeker's Chrome, 2026-11-09). So the list steps aside while a wallet
 *          connects: it comes back with the reason when the connection fails, and stays closed once connected.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09, testing v5.brot.markets on a Seeker)
 */
export function pickerShown(state: { open: boolean; connected: boolean; connecting: boolean }): boolean {
  return state.open && !state.connected && !state.connecting;
}

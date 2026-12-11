// The composer's trays (attached challenges, cited braindumps) are kept per conversation in local.ts;
// this tells the composer when a panel or the composer itself changed them.
import { Store, useStore } from '../../shell/services.ts'

const version = new Store(0)
export const bumpTrays = () => version.set(version.get() + 1)
export const useTrays = () => useStore(version)

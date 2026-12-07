/**
 * Fast re-entry. The stock engine only notices that a contract has closed (and that the next
 * purchase may start) when the NEXT TICK arrives, which adds up to one tick interval (1-2 s)
 * between "contract sold" and the next "buy". With fast execution on, the first `watch('before')`
 * after a sale resolves immediately and the end of a contract is not held back for a tick.
 *
 * It is armed once per sale, so bots that skip a purchase and loop still wait for a tick
 * (no busy loop). Turn it off in the browser console with:
 *   localStorage.setItem('saintfx_fast_exec', '0')
 */
let fast_entry_armed = false;

export const isFastExecutionEnabled = () => {
    try {
        return globalThis.localStorage?.getItem('saintfx_fast_exec') !== '0';
    } catch {
        return true;
    }
};

export const armFastEntry = () => {
    fast_entry_armed = isFastExecutionEnabled();
};

export const consumeFastEntry = () => {
    const was_armed = fast_entry_armed;
    fast_entry_armed = false;
    return was_armed;
};

export const isFastEntryArmed = () => fast_entry_armed;

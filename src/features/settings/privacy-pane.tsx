import { useEffect } from 'react';
import { Switch } from '@/components/switch';
import { usePriceStore } from '@/features/prices/price-store';
import { useDisplayStore } from '@/lib/stores/display-store';

export const PRICES_WHAT_IS_SENT = 'Sends only ticker symbols (like VOO or BTC) to Yahoo Finance, once a day. Never your accounts, amounts or anything else.';

/** Settings > Privacy: the one thing that reaches the internet with anything about what you hold. */
export function PrivacyPane() {
  const { enabled, loaded, load, setEnabled } = usePriceStore();
  const hidden = useDisplayStore((s) => s.amountsHidden);
  const setHidden = useDisplayStore((s) => s.setAmountsHidden);
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  return (
    <section aria-label="Privacy" className="flex flex-col gap-3">
      <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
        Your data stays on this Mac. Nothing about it is sent anywhere unless you turn it on here (update checks are in Updates).
      </p>
      <Switch label="Hide amounts" checked={hidden} onChange={(v) => void setHidden(v)} />
      <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
        Shows every amount as ••• for sharing your screen or using the app in public. Press ⌘⇧H, or the eye beside Settings in the
        sidebar, to switch it from anywhere.
      </p>
      <Switch label="Daily prices" checked={enabled} onChange={(v) => void setEnabled(v)} />
      <p className="m-0 text-[12px]" style={{ color: 'var(--muted)' }}>
        {`Values your investments at each day's closing price instead of your files' dates. ${PRICES_WHAT_IS_SENT} Prices come from Yahoo Finance, and Kraken for crypto when Yahoo has none. Turning it off stops all price requests.`}
      </p>
    </section>
  );
}

import { LockKeyhole, MailPlus } from 'lucide-react';

const rupees = new Intl.NumberFormat('en-IN', {style:'currency',currency:'INR'});

export default function FileUnlockBanner({
  page, fileName, individualOffer, plans, purchaseBusy, purchaseError, buy,
  request, requestBusy, requestSent, requestError
}) {
  const offers = individualOffer ? [individualOffer, ...plans] : plans;

  return (
    <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-emerald-200 bg-white text-left shadow-sm">
      <div className="bg-emerald-950 px-4 py-4 text-white sm:px-5">
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-100">
          <LockKeyhole size={15} /> Page {page} is locked
        </div>
        <h2 className="mt-2 text-lg font-bold sm:text-xl">Unlock the full PDF</h2>
        {fileName && <p className="mt-1 break-words text-xs text-emerald-100">{fileName}</p>}
      </div>

      <div className="space-y-3 p-3 text-sm sm:p-4">
        {offers.map(offer => (
          <div key={offer.kind + ':' + offer.id} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
              <span>{offer.name}</span><span>{rupees.format(offer.price)}</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">{offer.validity} · {offer.unlocks}</p>
            {!!offer.permissions?.length && <p className="mt-1 text-xs text-slate-600">{offer.permissions.join(' · ')}</p>}
            <button type="button" onClick={() => buy(offer)} disabled={purchaseBusy}
              className="mt-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
              {offer.kind === 'individual' ? 'Buy This File' : 'Subscribe Now'}
            </button>
          </div>
        ))}

        {plans.length === 0 && (
          <div className="rounded-lg bg-emerald-50 p-3">
            <p className="text-xs text-emerald-950">
              {individualOffer ? 'Prefer to read this with a subscription? Ask the admin to include this PDF in a plan.'
                : 'Want to keep reading? Ask the admin to make this PDF available for purchase or subscription.'}
            </p>
            {requestSent ? <p role="status" className="mt-2 text-xs font-semibold text-emerald-900">Request sent to admin.</p> :
              <button type="button" onClick={request} disabled={requestBusy}
                className="mt-2 inline-flex items-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-white disabled:opacity-60">
                <MailPlus size={15} /> {requestBusy ? 'Sending request…' : 'Request Admin'}
              </button>}
            {requestError && <p role="alert" className="mt-2 text-xs text-red-700">{requestError}</p>}
          </div>
        )}
        {purchaseBusy && <p role="status" className="text-xs">Opening checkout…</p>}
        {purchaseError && <p role="alert" className="text-xs text-red-700">{purchaseError}</p>}
      </div>
    </div>
  );
}

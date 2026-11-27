import { useState, type FormEvent } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { CheckCircle2, HandHeart } from 'lucide-react';
import { FullLogo } from '../components/Logo';
import { Button, Card, errorText } from '../components/ui';
import { db } from '../lib/firebase';
import { PartnerFields } from './PastorsOffice';

/** Public: become a partner of the Pastor's office. */
export default function PublicPartner() {
  const [d, setD] = useState({ name: '', phone: '', email: '', amount: 0, frequency: 'Monthly', support: 'Finance and prayer', message: '' });
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await addDoc(collection(db, 'partners'), { name: d.name.trim(), phone: d.phone.trim(), email: d.email.trim(), amount: Number(d.amount) || 0, frequency: d.frequency, support: d.support, message: d.message.trim(), status: 'new', branchId: 'office', createdAt: serverTimestamp() });
      setDone(true);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <div className="min-h-screen bg-gradient-to-b from-royal-950 via-royal-900 via-[14rem] to-cream to-[26rem] px-4 py-10">
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center text-white">
          <div className="mx-auto mb-4 inline-block rounded-3xl bg-white p-3 shadow-xl"><FullLogo className="h-24" /></div>
          <h1 className="font-display text-3xl font-extrabold">Partner with the Pastor's office</h1>
          <p className="mt-2 text-sm text-royal-200">Stand with the vision of Throne of God's Grace Ministries in prayer and giving.</p>
        </div>
        <Card className="p-6">
          {done ? (
            <div className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
              <h2 className="mt-3 font-display text-xl font-bold text-royal-950">Thank you, {d.name.split(' ')[0]}!</h2>
              <p className="mt-1 text-sm text-stone-600">You are now registered as a partner. The office will be in touch.</p>
              <a href={`/pay?for=partnership${d.amount ? `&amount=${d.amount}` : ''}`}><Button variant="gold" className="mt-5"><HandHeart className="h-4 w-4" /> Give your partnership seed now</Button></a>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <PartnerFields d={d} setD={setD} />
              {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" variant="gold" loading={busy} className="w-full !py-3">Become a partner</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

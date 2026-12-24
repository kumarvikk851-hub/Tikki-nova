module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const diamonds = Math.floor(Number(body.diamonds || 0));
    const details = body.payoutDetails || {};
    const kyc = body.kyc || {};

    if (!idToken || diamonds < 500) {
      return res.status(400).json({ error: 'Invalid auth or minimum 500 diamonds required' });
    }

    const raxKey = process.env.RAZORPAYX_KEY_ID;
    const raxSecret = process.env.RAZORPAYX_KEY_SECRET;
    const raxAccount = process.env.RAZORPAYX_ACCOUNT_NUMBER;

    // Agar RazorpayX keys abhi Vercel par nahi lagi hain -> Option A (Manual) par safe fallback
    if (!raxKey || !raxSecret || !raxAccount) {
      return res.status(200).json({
        mode: 'manual',
        status: 'pending',
        note: 'RazorpayX keys not configured yet — manual payout mode'
      });
    }

    // 1. Firebase ID Token verify karein
    const fbApiKey = process.env.FIREBASE_API_KEY || 'AIzaSyA6C4A2iLh7IxIZYJIL0NMr2TaCRCYLlns';
    const fbProject = process.env.FIREBASE_PROJECT_ID || 'tikki-87f96';

    const authRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${fbApiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    });
    const authData = await authRes.json();
    const uid = authData?.users?.[0]?.localId;
    if (!authRes.ok || !uid) {
      return res.status(401).json({ error: 'Unauthorized user token' });
    }

    // 2. Firestore se asli diamonds balance check aur deduct karein
    const fsUrl = `https://firestore.googleapis.com/v1/projects/${fbProject}/databases/(default)/documents/users/${uid}`;
    const uRes = await fetch(fsUrl, { headers: { Authorization: `Bearer ${idToken}` } });
    const uDoc = await uRes.json();
    const curDiamonds = Number(uDoc?.fields?.diamonds?.integerValue || uDoc?.fields?.diamonds?.doubleValue || 0);

    if (curDiamonds < diamonds) {
      return res.status(400).json({ error: 'Insufficient diamonds balance in cloud' });
    }

    const newDiamonds = curDiamonds - diamonds;
    const patchRes = await fetch(`${fsUrl}?updateMask.fieldPaths=diamonds`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { diamonds: { integerValue: String(newDiamonds) } } })
    });
    if (!patchRes.ok) {
      return res.status(500).json({ error: 'Could not lock diamonds balance' });
    }

    const inrAmount = diamonds * 1.5;
    const raxAuth = 'Basic ' + Buffer.from(raxKey + ':' + raxSecret).toString('base64');

    // 3. RazorpayX Contact -> Fund Account -> Payout
    const cRes = await fetch('https://api.razorpay.com/v1/contacts', {
      method: 'POST',
      headers: { Authorization: raxAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: kyc.name || details.accName || 'Tikki Creator',
        contact: kyc.mobile || '',
        type: 'vendor',
        reference_id: uid
      })
    });
    const cData = await cRes.json();
    if (!cRes.ok || !cData.id) throw new Error(cData?.error?.description || 'Contact error');

    const faBody = details.method === 'upi'
      ? { contact_id: cData.id, account_type: 'vpa', vpa: { address: details.upiId } }
      : {
          contact_id: cData.id,
          account_type: 'bank_account',
          bank_account: {
            name: details.accName || kyc.name || 'Creator',
            ifsc: details.ifsc,
            account_number: details.accNumber
          }
        };

    const faRes = await fetch('https://api.razorpay.com/v1/fund_accounts', {
      method: 'POST',
      headers: { Authorization: raxAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify(faBody)
    });
    const faData = await faRes.json();
    if (!faRes.ok || !faData.id) throw new Error(faData?.error?.description || 'Fund account error');

    const pRes = await fetch('https://api.razorpay.com/v1/payouts', {
      method: 'POST',
      headers: { Authorization: raxAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_number: raxAccount,
        fund_account_id: faData.id,
        amount: Math.round(inrAmount * 100),
        currency: 'INR',
        mode: details.method === 'upi' ? 'UPI' : 'IMPS',
        purpose: 'payout',
        queue_if_low_balance: true,
        reference_id: 'wd_' + Date.now()
      })
    });
    const pData = await pRes.json();
    if (!pRes.ok || !pData.id) throw new Error(pData?.error?.description || 'Payout failed');

    return res.status(200).json({
      mode: 'auto',
      status: pData.status || 'processing',
      payoutId: pData.id
    });
  } catch (err) {
    // Agar RazorpayX mein koi setup error ho toh Manual mode fallback
    return res.status(200).json({
      mode: 'manual',
      status: 'pending',
      note: err.message || 'Fallback to manual payout'
    });
  }
};

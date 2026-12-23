module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : (req.body || {});

    const ALLOWED_PACKS = {
      10: 100,
      49: 500,
      99: 1050,
      399: 4350,
      599: 6590,
      799: 9190,
      999: 11990,
      1199: 14990,
      1499: 19490,
      1999: 26990,
      2999: 41990,
      5999: 86990,
      9999: 149990
    };

    let amount = 0;
    let coins = 0;

    if (body.amount !== undefined || body.price !== undefined) {
      const reqAmt = Number(body.amount !== undefined ? body.amount : body.price);
      if (ALLOWED_PACKS[reqAmt]) {
        amount = reqAmt;
        coins = ALLOWED_PACKS[reqAmt];
      }
    } else if (body.coins !== undefined) {
      const reqCoins = Number(body.coins);
      const found = Object.entries(ALLOWED_PACKS).find(([, c]) => c === reqCoins);
      if (found) {
        amount = Number(found[0]);
        coins = found[1];
      }
    }

    if (!amount || !coins) {
      return res.status(400).json({ error: 'Invalid coin pack amount' });
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      return res.status(500).json({ error: 'Razorpay keys not configured on Vercel' });
    }

    const authHeader = 'Basic ' + Buffer.from(keyId + ':' + keySecret).toString('base64');

    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amount * 100,
        currency: 'INR',
        receipt: 'tn_' + Date.now()
      })
    });

    const data = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(rzpRes.status).json({
        error: (data.error && data.error.description) || 'Razorpay order failed'
      });
    }

    return res.status(200).json({
      id: data.id,
      orderId: data.id,
      amount: data.amount,
      currency: data.currency,
      key: keyId,
      keyId: keyId,
      coins: coins
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
};

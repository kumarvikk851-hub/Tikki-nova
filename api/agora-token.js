const { RtcTokenBuilder, RtcRole } = require('agora-token');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const channel = String(body.channel || body.channelName || '').trim();
    const uid = Number(body.uid || 0);
    const role = body.role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;

    if (!channel) return res.status(400).json({ error: 'Channel required' });

    const appId = (process.env.AGORA_APP_ID || '').trim();
    const appCertificate = (process.env.AGORA_APP_CERTIFICATE || '').trim();
    if (!appId || !appCertificate) {
      return res.status(500).json({ error: 'Agora keys not set on Vercel' });
    }

    const ttl = 3600;
    const token = RtcTokenBuilder.buildTokenWithUid(appId, appCertificate, channel, uid, role, ttl, ttl);
    return res.status(200).json({ token, appId, channel, uid });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Token error' });
  }
};

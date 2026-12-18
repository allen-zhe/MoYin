import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, RefreshCw, Smartphone, Wifi, ShieldCheck } from 'lucide-react';
import { Modal, Button, Toggle } from './ui.jsx';

function activityText(visit) {
  if (!visit || Date.now() - visit.time > 45000) return '等待扫码';
  return {
    entry: '已打开连接码页',
    expired: '收到失效链接，请重新扫码',
    opened: '收到下单页请求',
    connected: '已收到设备连接确认',
  }[visit.status] || '等待扫码';
}

export function ReceiveDialog({ open, receive, settings, onClose, onRefresh, onToggle, onOpenSettings, notify }) {
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preferred, setPreferred] = useState('');
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!open) { setResult(null); return; }
    let stale = false;
    let timer;
    setResult(null);
    async function check() {
      try {
        const info = await window.cloudPrint.diagnoseReceive(preferred);
        if (stale) return;
        if (preferred && info.address !== preferred) setPreferred('');
        setResult(info);
      } catch {
        if (!stale) setResult({ error: true });
      } finally {
        if (!stale) timer = setTimeout(check, 3000);
      }
    }
    check();
    return () => { stale = true; clearTimeout(timer); };
  }, [open, preferred, receive?.running, receive?.token, receive?.port, revision]);

  const running = result?.running ?? receive?.running;
  const url = result?.localOK && !result.dnsError && !busy && receive?.token === result.token ? result.url : '';
  const address = result?.address;
  const network = result?.interfaces?.find((entry) => entry.address === address);
  const base = url ? new URL(url).origin : '';
  const secure = !!result?.hostname;
  const status = result?.error ? '检查失败，请刷新' : !result || busy ? '正在检查连接…'
    : result.startError ? '启动失败' : !running ? '接收服务未启动' : !address ? '请先连接 Wi-Fi 或手机热点'
    : !result.localOK ? (secure ? 'HTTPS 自检失败' : '本机访问失败，请刷新地址')
    : result.dnsError ? '域名解析异常' : secure ? 'HTTPS 加密 · 本机自检通过' : 'HTTP 明文 · 本机自检通过';
  const guidance = result?.startError || (secure && !result.localOK && address
    ? '请检查证书有效期、完整证书链和电脑时间，更新证书后刷新地址。'
    : result?.dnsError) || (secure ? '域名需指向本机 ' + address + '。换网后请更新 DNS 解析。'
    : '用手机扫码下单。仅在可信网络使用 HTTP，可在传输设置中启用 HTTPS。');

  useEffect(() => {
    let stale = false;
    setQr(null);
    if (!url || !open) return;
    QRCode.toDataURL(url, {
      width: 440, margin: 4, color: { dark: '#153f26', light: '#ffffff' },
    }).then((src) => { if (!stale) setQr({ src, url }); })
      .catch(() => { if (!stale) notify?.('二维码生成失败，请使用下方地址和连接码', 'error'); });
    return () => { stale = true; };
  }, [open, url, notify]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      notify?.('下单链接已复制');
    } catch { notify?.('复制失败，请手动选择地址', 'error'); }
  };

  const refresh = async () => {
    setBusy(true);
    try {
      if (!running && !settings.receiveEnabled) onToggle(true);
      else await onRefresh?.();
      setRevision((v) => v + 1);
    } catch (err) { notify?.(err.message || '启动失败', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="手机传输"
      subtitle="手机和电脑连同一个 Wi-Fi，或让电脑连接手机开的热点。"
      size="md" className="receive-modal">
      <div className="receive-layout">
        <div className="receive-qr-card">
          <div className={`receive-status ${url ? 'on' : ''}`} role="status">
            <span className="pulse-dot" />{status}
          </div>
          <div className="receive-qr">
            {qr && qr.url === url ? <img src={qr.src} alt="手机传输二维码" /> : (
              <div className="qr-placeholder"><Smartphone size={36} /><span>{url ? '正在生成二维码…' : status}</span></div>
            )}
          </div>
          <div className="receive-activity" aria-live="polite">{url ? activityText(result.lastVisit) : '连接正常后显示二维码'}</div>
          <div className="receive-qr-actions">
            <Button variant="primary" size="sm" icon={Copy} onClick={copy} disabled={!url}>复制链接</Button>
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={refresh} disabled={busy}>
              {busy ? '检查中…' : running ? '刷新地址' : '启动接收'}
            </Button>
          </div>
        </div>
        <div className="receive-info">
          <h4><Wifi size={16} /> 连接网络</h4>
          {result?.interfaces?.length > 1 ? (
            <select className="control select" aria-label="选择手机连接的网络" value={preferred} onChange={(e) => setPreferred(e.target.value)}>
              <option value="">自动选择 · {result.interfaces[0].name}</option>
              {result.interfaces.map((entry) => <option key={entry.address} value={entry.address}>{entry.name} · {entry.address}</option>)}
            </select>
          ) : <div className="receive-network">{network?.name || (result ? '未找到可用局域网' : '检查中…')}</div>}
          <p className="receive-guidance">{guidance}</p>
          <div className="receive-manual">
            <b>扫码打不开？</b>
            <p>在手机浏览器输入下方完整地址，再输入连接码。</p>
            <div><span>地址</span><code>{url ? base : '—'}</code></div>
            <div><span>连接码</span><code>{url ? result.token.toUpperCase() : '—'}</code></div>
          </div>
          <div className="receive-note"><ShieldCheck size={16} />本机自检仅检查电脑端。若一直显示等待扫码，请确认两台设备能在当前网络互访。</div>
          <div className="receive-switch-row">
            <label>启用手机传输</label>
            <Toggle checked={!!settings.receiveEnabled} onChange={(v) => onToggle?.(v)} label="启用手机传输" />
          </div>
          <button type="button" className="link-btn" onClick={onOpenSettings}>打开传输设置 →</button>
        </div>
      </div>
      <div className="receive-foot">关闭此窗口不影响接收。顾客提交后，可按订单号搜索文件。</div>
    </Modal>
  );
}

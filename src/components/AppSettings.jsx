import { useState, useEffect } from 'react';
import { Palette, Printer, Tags, BookOpen, FolderOpen, Keyboard, Monitor, Smartphone, Info, ExternalLink, Github, PlugZap, Plus, Trash2 } from 'lucide-react';
import { Appearance } from './Appearance.jsx';
import { Modal, Toggle, Button, Select } from './ui.jsx';
import { APP_NAME, APP_NAME_EN, APP_VERSION, GITHUB_ISSUES_URL, GITHUB_URL, LICENSE_NAME, UPSTREAM_NOTE } from '../lib/constants.js';

function Row({ label, hint, children }) {
  return (
    <div className="settings-row">
      <div className="settings-row-label">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}

function MobileAccessSettings({enabled}){
  const [rows,setRows]=useState([]);

  const [error,setError]=useState('');
  const [pending,setPending]=useState('');
  async function refresh(id,block){
    try {
      const list = await window.cloudPrint.mobileAccess(id,block);
      if (!Array.isArray(list)) throw Error();
      setRows(list);
      setPending('');
      setError('');
    } catch { setError('访问记录已变化或无法保存，请刷新后重试。'); }
  }
  useEffect(()=>{refresh()},[]);
  return <details style={{padding:'12px 0'}}>
    <summary style={{cursor:'pointer'}}>扫码访问与黑名单 · 已拉黑 {rows.filter(r=>r.blocked).length}</summary>
    <p>清除 Cookie 或换浏览器后，浏览器规则可能失效。IP 仅供核对。</p>
    {enabled&&<p>接口拉黑会影响同一网络接口下的所有浏览器。只可选择最近 45 秒内确认的接口，网关和无法识别的连接仅支持浏览器拉黑。</p>}
    {rows.filter(r=>r.id.startsWith('mac:')).map(r=><Row key={r.id} label={'接口 · '+r.id.slice(-10)} hint={enabled?'已拉黑':'已暂停'}>
      <Button size="sm" onClick={()=>refresh(r.id,false)}>解除接口拉黑</Button>
    </Row>)}
    <Button size="sm" onClick={()=>refresh()}>刷新最近访问</Button>
    {error&&<p role="alert">{error}</p>}
    {!rows.length&&!error&&<p>暂无访问记录</p>}
    <div style={{maxHeight:280,overflow:'auto'}}>
      {rows.filter(r=>!r.id.startsWith("mac:")).map(r=><Row key={r.id} label={'终端 · '+r.id.slice(-6)+(r.blocked?' · 已拉黑':'')}
        hint={[r.id,r.order,r.ip,enabled&&(r.network?'接口 '+r.network.slice(-10):'无可用接口'),r.time&&new Date(r.time).toLocaleString()].filter(Boolean).join(' · ')}>
        {enabled&&r.network&&!rows.some(b=>b.id===r.network)&&Date.now()-r.time<45000&&
          <Button size="sm" onClick={()=>pending===r.network?refresh(r.network,true):setPending(r.network)}>
            {pending===r.network?'确认拦截此接口':'拉黑接口'}</Button>}
        {(pending===r.id||pending===r.network)&&<Button size="sm" onClick={()=>setPending('')}>取消</Button>}
        <Button size="sm" onClick={()=>r.blocked||pending===r.id?refresh(r.id,!r.blocked):setPending(r.id)}>
          {r.blocked?'解除拉黑':pending===r.id?'确认拉黑':'拉黑浏览器'}</Button>
      </Row>)}
    </div>
  </details>;
}

function ReceiveTlsSettings({ config, onApply, receive }) {
  const [draft, setDraft] = useState(config);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (patch) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setMessage('');
  };
  const pick = async (kind) => {
    try {
      const file = await window.cloudPrint.pickReceivePem(kind);
      if (file) change({ [kind + 'Path']: file });
    } catch { setMessage('无法选择文件，请重试。'); }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const next = { ...draft, hostname: draft.hostname.trim().toLowerCase() };
      const result = await window.cloudPrint.validateReceiveTls(next);
      if (result.error) {
        setMessage(result.error + ' 未应用更改。');
        return;
      }
      setDraft(next);
      onApply({ receiveTls: next });
      setMessage(result.expires ? '已保存，证书有效期至 ' + new Date(result.expires).toLocaleDateString() + '。请打开二维码检查解析和信任链。' : '已切换为 HTTP 明文传输。');
    } catch { setMessage('配置校验失败，请重试。'); }
    finally { setBusy(false); }
  };
  return (
    <section className="receive-tls">
      <Row label="HTTPS 加密传输" hint={config.enabled ? '已配置 ' + config.hostname : '当前配置为 HTTP，仅建议在可信网络使用'}>
        <Toggle label="HTTPS 加密传输" disabled={busy} checked={draft.enabled} onChange={(enabled) => change({ enabled })} />
      </Row>
      {draft.enabled && <>
        <Row label="下单域名" hint="将 A 记录指向电脑的局域网 IPv4">
          <input className="control input" aria-label="下单域名" placeholder="print.example.com" value={draft.hostname}
            disabled={busy} onChange={(event) => change({ hostname: event.target.value })} />
        </Row>
        {['cert', 'key'].map((kind) => (
          <Row key={kind} label={kind === 'cert' ? '完整证书链' : '私钥'} hint={draft[kind + 'Path'] ||
            (kind === 'cert' ? '包含站点及中间证书的 PEM' : '未加口令的 PEM，仅在本机读取')}>
            <Button size="sm" icon={FolderOpen} disabled={busy} onClick={() => pick(kind)}>{kind === 'cert' ? '选择证书' : '选择私钥'}</Button>
          </Row>
        ))}
      </>}
      {(draft.enabled || config.enabled) && <div className="receive-mini">
        <div>
          <b>{draft.enabled ? '证书更新后可重新应用' : '关闭后，手机号和文件将以明文传输'}</b>
          <span>应用时可能重启接收服务，请在空闲时操作。</span>
        </div>
        <Button variant="primary" size="sm" disabled={busy} onClick={apply}>{draft.enabled ? '校验并应用' : '切换为 HTTP'}</Button>
      </div>}
      <div role="status">{receive?.startError || message}</div>
    </section>
  );
}

function FindChatFolders({ dirs, onAdd }) {
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const key = dir => dir.toLowerCase().replaceAll('\\', '/').replace(/\/?$/, '/');
  async function find() {
    setBusy(true);
    setFailed(false);
    try {
      setResults(await window.cloudPrint.discoverWatchFolders());
    } catch {
      setFailed(true);
      setResults(null);
    } finally { setBusy(false); }
  }
  return <>
    <Row label="微信和 QQ" hint="只查找常用保存位置，点「添加」后才开始监听。">
      <Button variant="ghost" size="sm" icon={FolderOpen} disabled={busy} onClick={find}>
        {busy ? '正在查找…' : results ? '重新查找' : '查找接收文件夹'}
      </Button>
    </Row>
    {failed && <p>查找失败，请手动添加接收文件夹。</p>}
    {results && <>
      {results.map(({dir,label}) => {
        const covered = dirs.some(d => key(dir).startsWith(key(d)));
        const overlap = dirs.some(d => key(d).startsWith(key(dir)));
        return <Row key={dir} label={label} hint={<span style={{overflowWrap:'anywhere'}}>{dir}</span>}>
          {covered ? '已添加' : overlap ? '已添加子目录' :
            <Button size="sm" icon={Plus} onClick={()=>onAdd([dir])}>添加</Button>}
        </Row>;
      })}
      <p className="settings-callout">{results.length ? '没找到需要的账号？' : '没找到接收文件夹。'}在微信或 QQ 里右键已下载的文件，选择「打开文件夹」，再用下方的「添加文件夹」选择该目录。按月存放的文件，请选月份的上一级。</p>
    </>}
  </>;
}

export function AppSettings({ open, schemes=[], settings, receive, initialAnchor, priceUnlocked, security, onOpenPrintSettings, onOpenSecurity, onRequireUnlock, onClose, onChange, watchDirs = [], watchStatus = {}, onPickDir, onAddWatchDirs, onPickReceiveDir, onOpenReceive, onOpenLabel, notify }) {
  const [officeResult,setOfficeResult] = useState('');
  const [anchor, setAnchor] = useState(initialAnchor || 'price');
  useEffect(() => {
    if (open) setAnchor(initialAnchor || 'price');
  }, [open, initialAnchor]);
  const update = (patch) => onChange?.(patch);
  const securityLocked = !!(security?.enabled && security?.credential?.hash && !priceUnlocked);
  const multi=schemes.length>1;
  const mobileScheme=multi?schemes.find(s=>s.id===settings.mobileSchemeId):schemes[0];
  const needsChoice=multi&&!mobileScheme;
  const ownerChange=patch=>onRequireUnlock(()=>update(patch));
  const sections = [
    { id: 'price', icon: Tags, label: '打印价格与项目' },
    { id: 'binding', icon: BookOpen, label: '装订与封面' },
    { id: 'print', icon: Printer, label: '打印与归档' },
    { id: 'appearance', icon: Palette, label: '外观与配色' },
    { id: 'shortcut', icon: Keyboard, label: '快捷键与启动' },
    { id: 'receive', icon: Smartphone, label: '手机传输' },
    { id: 'watch', icon: FolderOpen, label: '监听文件夹' },
    { id: 'erp', icon: PlugZap, label: 'ERP 接口（预留）' },
    { id: 'about', icon: Info, label: '开源与关于' },
  ];

  return (
    <Modal open={open} onClose={onClose} title="设置" size="md" className="app-settings-modal">
      <div className="settings-layout">
        <nav className="settings-nav">
          {sections.map((s) => (
            <button key={s.id} type="button" className={anchor === s.id ? 'active' : ''} onClick={() => setAnchor(s.id)}><s.icon size={16} />{s.label}</button>
          ))}
        </nav>
        <div className="settings-content" key={anchor}>
          {anchor === 'watch' && <>
            <h4>监听文件夹</h4>
            <Row label="自动整理新文件" hint="包含所有子文件夹。首次添加跳过历史文件，恢复时补收暂停期间的新文件。">
              <Toggle checked={!!watchDirs.length && !settings.watchPaused} disabled={!watchDirs.length}
                label="监听新文件" onChange={v=>update({watchPaused:!v})} />
            </Row>
            <FindChatFolders dirs={watchDirs} onAdd={onAddWatchDirs} />
            <Row label={'已添加 ' + watchDirs.length + ' 个目录'} hint="可按住 Ctrl 多选，不同目录分别归堆。">
              <Button size="sm" icon={Plus} onClick={onPickDir}>添加文件夹</Button>
            </Row>
            <p className="settings-callout">只接收已下载到电脑的文件。手动添加 xwechat_files 可监听所有微信账号，换月后无需重新设置。</p>
            {watchDirs.map(dir => <Row key={dir} label={<span style={{overflowWrap:'anywhere'}}>{dir}</span>}
              hint={settings.watchPaused ? '已暂停' : watchStatus[dir] || '正在准备…'}>
              <Button variant="ghost" size="sm" icon={Trash2} onClick={()=>{
                const next = watchDirs.filter(d=>d!==dir);
                update({watchDirs:next, watchDir:next[0] || ''});
              }}>移除</Button>
            </Row>)}
          </>}
          {anchor === 'appearance' && <Appearance settings={settings} onChange={onChange} />}
          {anchor === 'price' ? (
            <>
              <h4>打印价格与项目</h4>
              <p className="settings-callout">
                价格表已经收进设置里。单价、阶梯价、满额折扣与装订价格受密码保护；纸张、颜色、双面、方向等打印选项可以自由修改。
              </p>
              <Row label="价格表" hint={securityLocked ? '已锁定，需要密码' : '可查看与修改'}>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (securityLocked) onRequireUnlock?.(() => onOpenPrintSettings?.());
                    else onOpenPrintSettings?.();
                  }}
                >
                  打开价格表
                </Button>
              </Row>
              <Row
                label="老板与员工密码"
                hint={security?.enabled && security?.credential
                  ? security.freeSchemeSwitch?'员工免密切换本单方案，老板管理总价表':(security.staff?'员工可凭密码切换本单方案，老板管理总价表':'仅老板可修改总价表和切换本单方案')
                  : '未开启：任何人都能改价格'}
              >
                <Button variant="ghost" size="sm" onClick={onOpenSecurity}>
                  {security?.enabled && security?.credential ? '修改 / 关闭' : '设置密码'}
                </Button>
              </Row>
            </>
          ) : null}

          {anchor === 'print' ? (
            <>
              <h4>PDF 与 Office 打印方式</h4>
              <Row label="PDF 作为图片打印" hint="Word、PPT、Excel 转为 PDF 后也默认原生打印。开启后以上文件均作为图片打印，适用于缺字或排版异常。">
                <Toggle checked={!!settings.pdfAsImage} onChange={(v) => update({ pdfAsImage: v })} label="PDF 作为图片打印" />
              </Row>
              <h4>打印后处理</h4>
              <Row label="打印后自动归档" hint="打印完成后立即把堆叠移入“已归档”，避免列表越积越多"><Toggle checked={settings.autoArchive} onChange={(v) => update({ autoArchive: v })} label="打印后自动归档" /></Row>
              <Row label="自动打标签" hint="每个堆叠一次，先后顺序在「订单页与标签」中设置"><Toggle checked={settings.autoLabel} onChange={(v) => update({ autoLabel: v })} label="自动打标签" /></Row>
              <Row label="会员自动收款" hint="已关联会员的订单打印后自动记为已收款"><Toggle checked={settings.autoPayment} onChange={(v) => update({ autoPayment: v })} label="会员自动收款" /></Row>
              <Row label="入队后退出堆叠" hint="提交打印后立即归档当前堆叠，不再追加文件"><Toggle checked={settings.removeAfterPrint} onChange={(v) => update({ removeAfterPrint: v })} label="入队后退出堆叠" /></Row>
              <Row label="打印后删除接收件" hint="完整提交后仅清理未修改的手机上传正文，保留手工追加的本地文件"><Toggle checked={settings.deleteAfterScan} onChange={(v) => update({ deleteAfterScan: v })} label="打印后删除接收件" /></Row>
              <Row label="分次打印提醒" hint="同一客户在设定时间内再次打印时给出合并提醒">
                <div className="split-row">
                  <span>时间</span>
                  <input className="control input hours-input" type="number" min="1" max="72" value={settings.splitHours} onChange={(e) => update({ splitHours: Math.max(1, Number(e.target.value) || 12) })} />
                  <span>小时</span>
                  <Toggle checked={settings.splitReminder} onChange={(v) => update({ splitReminder: v })} label="分次打印提醒" />
                </div>
              </Row>
              <h4>堆叠显示</h4>
              <Row label="重复文件提醒" hint="在本机比对工作台文件的内容、路径和文件名，归档订单不参与"><Toggle checked={settings.duplicateHighlight} onChange={(v) => update({ duplicateHighlight: v })} label="重复文件提醒" /></Row>
              <h4>图片与拼版</h4>
              <Row label={settings.pdfAsImage ? '图片与 PDF 渲染分辨率' : '图片与拼版渲染分辨率'} hint="仅影响图片、拼版和位图输出，不改变打印机属性。">
                <Select value={String(settings.pdfDpi || 300)} onChange={(e) => update({ pdfDpi: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })} className="quality-select">
                  <option value="auto">自动（文档 300 / 照片 600）</option>
                  <option value="150">150 DPI（标准）</option>
                  <option value="300">300 DPI（高清，推荐）</option>
                  <option value="600">600 DPI（超高清，较慢）</option>
                </Select>
              </Row>
            </>
          ) : null}

          {anchor === 'shortcut' ? (
            <>
              <h4><Keyboard size={15} /> 快捷键</h4>
              <Row label="启用快捷键"><Toggle checked={settings.shortcuts} onChange={(v) => update({ shortcuts: v })} label="启用快捷键" /></Row>
              <Row label="显示主窗口"><kbd>Ctrl + Q</kbd></Row>
              <Row label="打印当前堆叠"><kbd>P</kbd></Row>
              <Row label="关闭并打标签"><kbd>Ctrl + W</kbd></Row>
              <Row label="关闭且不打标签"><kbd>Ctrl + E</kbd></Row>
              <h4><Monitor size={15} /> 启动设置</h4>
              <Row label="开机自启" hint="登录 Windows 后在后台启动接收服务"><Toggle checked={settings.autoStart} onChange={(v) => update({ autoStart: v })} label="开机自启" /></Row>
              <Row label="Office 转换引擎" hint="Word/Excel/PPT 转 PDF 用；自动＝先 Office 再 WPS">
                <Select value={settings.officeEngine || 'auto'} onChange={(e) => update({ officeEngine: e.target.value })}>
                  <option value="auto">自动（Office → WPS）</option>
                  <option value="office">仅 Microsoft Office</option>
                  <option value="wps">仅 WPS</option>
                </Select>
              </Row>
              <Row label="Office 转换诊断" hint={officeResult||'检查墨印组件和本机 Office / WPS 注册情况，不打开文档。'}>
                <Button size="sm" disabled={officeResult==='检测中…'} onClick={async()=>{
                  setOfficeResult('检测中…');
                  try { setOfficeResult(await window.cloudPrint.checkOffice()); }
                  catch { setOfficeResult('检测失败，请重启墨印后重试。'); }
                }}>检测组件</Button>
              </Row>
            </>
          ) : null}

          {anchor === 'receive' ? (
            <>
              <h4><Smartphone size={15} /> 手机传输</h4>
              <Row label="启用手机传输" hint="支持同一 Wi-Fi 或电脑连接手机热点">
                <Toggle checked={settings.receiveEnabled} onChange={(v) => update({ receiveEnabled: v })} label="启用手机传输" />
              </Row>
              {multi&&<div className="mobile-rate-choice">
                <b>{needsChoice?'多套价格方案 · 手机价格已关闭':'手机仅使用「'+mobileScheme.name+'」'}</b>
                <p>{needsChoice?'为避免公开其他客户的价格，请先选择一套手机公开方案，再按需开启下方功能。扫码下单不受影响。':'切换工作台或堆叠方案不影响手机价格。更换公开方案后，需要重新开启下方功能。'}</p>
                <Select aria-label="手机公开方案" value={mobileScheme?.id||''} onChange={e=>{
                  const mobileSchemeId=e.target.value;
                  ownerChange({mobileSchemeId,mobilePriceList:false,mobileAutoQuote:false});
                }}>
                  <option value="">不公开价格 · 仅下单</option>
                  {schemes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>}
              <Row label="显示手机价格表" hint={needsChoice?'选择上方公开方案后即可开启':'顾客无需选文件即可查看价格表和装订价格。修改后刷新手机页生效。'}>
                <Toggle disabled={needsChoice} checked={!needsChoice && settings.mobilePriceList !== false} onChange={(v) => ownerChange({ mobilePriceList: v })} label="显示手机价格表" />
              </Row>
              <Row label="手机自动报价" hint="选择文档后临时传至柜台读取页数，自动显示预估费用。关闭不影响柜台计价。">
                <Toggle disabled={needsChoice} checked={!needsChoice && settings.mobileAutoQuote !== false} onChange={(v) => ownerChange({ mobileAutoQuote: v })} label="手机自动报价" />
              </Row>
              <Row label="显示访问识别提示" hint="在手机下单页告知顾客浏览器识别及局域网信息的用途。刷新手机页生效。">
                <Toggle checked={settings.mobileAccessNotice===true} onChange={v=>update({mobileAccessNotice:v})} label="显示访问识别提示" />
              </Row>
              <Row label="MAC 辅助拉黑（实验性）" hint="仅 Windows 局域网 IPv4。开启后刷新手机页，再在下方选择拉黑接口。随机 MAC 可能变化，共享网络存在误封风险。关闭即暂停接口规则，浏览器规则不受影响。">
                <Toggle checked={settings.mobileMacBlock===true} onChange={v=>update({mobileMacBlock:v})} label="MAC 辅助拉黑（实验性）" />
              </Row>
              <MobileAccessSettings enabled={settings.mobileMacBlock===true}/>
              <Row label="服务端口" hint="如果端口被占用会自动顺延；修改后到二维码页点“刷新地址”">
                <input className="control input small-input" type="number" min="1024" max="65535" value={settings.receivePort} onChange={(e) => update({ receivePort: Math.max(1024, Math.min(65535, Number(e.target.value) || 18666)) })} />
              </Row>
              <Row label="接收目录" hint={settings.receiveDir || '默认保存在 %APPDATA%\\moprint\\received\\日期'}>
                <Button variant="ghost" size="sm" icon={FolderOpen} onClick={onPickReceiveDir}>选择文件夹</Button>
              </Row>
              <div className={`receive-mini ${receive?.running ? 'on' : ''}`}>
                <div>
                  <b>{receive?.running ? (receive.hostname ? 'HTTPS 加密服务运行中' : 'HTTP 明文服务运行中') : '传输服务未启动'}</b>
                  <span>{receive?.running ? `当前端口 ${receive.port}，打开二维码可检查连接` : '可在二维码窗口启动接收'}</span>
                </div>
                <Button variant="primary" size="sm" onClick={onOpenReceive}>打开二维码</Button>
              </div>
              <ReceiveTlsSettings config={settings.receiveTls} receive={receive} onApply={onChange} />
              <Row label="模拟打印" hint="没有打印机时也能走完订单、标签与收款流程">
                <Toggle checked={settings.simulatePrint} onChange={(v) => update({ simulatePrint: v })} label="模拟打印" />
              </Row>
            </>
          ) : null}

          {anchor === 'binding' ? (
            securityLocked ? (
              <>
                <h4>装订与封面</h4>
                <p className="settings-callout">装订方式与价格受密码保护，解锁后可编辑。</p>
                <Button variant="primary" size="sm" onClick={() => onRequireUnlock?.(() => {})}>解锁设置</Button>
              </>
            ) : (
            <>
              <h4>装订方式与价格</h4>
              <p className="settings-callout">
                这些选项会出现在手机下单页。每个装订方式可以有自己的附加费；「选项」可以当颜色或覆膜方式使用，单独设价格。
                勾选「随机」后，手机端会出现「随机颜色」由店员按库存选择。
              </p>
              {(settings.bindings || []).map((b, bi) => (
                <div className="binding-editor" key={b.id}>
                  <div className="binding-editor-head">
                    <input
                      className="control input"
                      value={b.name}
                      onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, name: e.target.value } : x) })}
                    />
                    <input
                      className="control input binding-price"
                      type="number"
                      min="0"
                      step="0.5"
                      value={b.price}
                      onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x) })}
                    />
                    <label className="binding-flag">
                      <input type="checkbox" checked={!!b.randomOption} onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, randomOption: e.target.checked } : x) })} />
                      随机
                    </label>
                    <label className="binding-flag">
                      <input type="checkbox" checked={!!b.cover} onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, cover: e.target.checked } : x) })} />
                      可上传封面
                    </label>
                    <Button variant="ghost" size="sm" icon={Trash2} onClick={() => update({ bindings: settings.bindings.filter((_, i) => i !== bi) })}>
                      删除
                    </Button>
                  </div>
                  <div className="binding-options">
                    {(b.options || []).map((o, oi) => (
                      <div className="binding-option" key={o.id}>
                        <input
                          className="control input"
                          value={o.name}
                          onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, options: x.options.map((y, j) => j === oi ? { ...y, name: e.target.value } : y) } : x) })}
                        />
                        <input
                          className="control input binding-price"
                          type="number"
                          min="0"
                          step="0.5"
                          value={o.price}
                          onChange={(e) => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, options: x.options.map((y, j) => j === oi ? { ...y, price: Math.max(0, Number(e.target.value) || 0) } : y) } : x) })}
                        />
                        <Button variant="ghost" size="sm" onClick={() => update({ bindings: settings.bindings.map((x, i) => i === bi ? { ...x, options: x.options.filter((_, j) => j !== oi) } : x) })}>删</Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Plus}
                      onClick={() => update({
                        bindings: settings.bindings.map((x, i) => i === bi ? ({
                          ...x,
                          options: [...(x.options || []), { id: `opt_${Date.now().toString(36)}`, name: b.cover ? '颜色/材质' : '选项', price: 0 }],
                        }) : x),
                      })}
                    >
                      添加选项
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                onClick={() => update({
                  bindings: [...(settings.bindings || []), { id: `bind_${Date.now().toString(36)}`, name: '新装订方式', price: 0, options: [], randomOption: false, cover: false }],
                })}
              >
                添加装订方式
              </Button>
            </>
            )
          ) : null}

          {anchor === 'erp' ? (
            <>
              <h4><PlugZap size={15} /> ERP 接入（预留）</h4>
              <p className="settings-callout">客户档案默认仅保存在本机。启用 ERP 后订单可包含客户姓名和文件名，客户电话和配送地址不会自动上传。</p>
              <Row label="启用 ERP 同步" hint="启用后，打印完成与收款会尝试推送到下方接口"><Toggle checked={!!settings.erpEnabled} onChange={(v) => update({ erpEnabled: v })} label="启用 ERP 同步" /></Row>
              <Row label="接口地址" hint="例如 https://erp.example.com/api/moprint">
                <input className="control input erp-url-input" value={settings.erpEndpoint || ''} onChange={(e) => update({ erpEndpoint: e.target.value })} placeholder="https://" />
              </Row>
              <Row label="访问令牌" hint="通过 Authorization: Bearer 发送">
                <input className="control input erp-token-input" type="password" value={settings.erpToken || ''} onChange={(e) => update({ erpToken: e.target.value })} placeholder="可选" />
              </Row>
              <Row label="自动同步收款" hint="收款、退款时同时推送流水"><Toggle checked={!!settings.erpAutoSync} onChange={(v) => update({ erpAutoSync: v })} label="自动同步收款" /></Row>
              <div className="settings-callout">
                适配器位置：<code>src/lib/erp.js</code>。客户查询与档案写入接口为 <code>fetchCustomer / upsertCustomer</code>，需单独对接。
              </div>
            </>
          ) : null}

          {anchor === 'about' ? (
            <div className="settings-about">
              <h4><Info size={15} /> 开源与关于</h4>
              <div className="opensource-card">
                <div className="opensource-badge">AGPLv3</div>
                <div>
                  <b>{APP_NAME} {APP_NAME_EN}</b>
                  <span>完全免费的开源项目，遵循 {LICENSE_NAME}，是 {UPSTREAM_NOTE}。</span>
                </div>
              </div>
              <Row label="应用版本"><b>{APP_NAME} v{APP_VERSION}</b></Row>
              <Row label="检查更新" hint="启动时在后台连接 GitHub 检查新版本">
                <Toggle checked={settings.updateCheck !== false} onChange={(v) => update({ updateCheck: v })} label="检查更新" />
              </Row>
              {settings.updateSkipVersion ? (
                <Row label="已跳过的版本" hint="该版本不再提示；出现更新版本会重新提示">
                  <span className="skip-version">{settings.updateSkipVersion}</span>
                  <Button variant="ghost" size="sm" onClick={() => update({ updateSkipVersion: '' })}>清除</Button>
                </Row>
              ) : null}
              <Row label="运行平台"><b>Windows · Electron</b></Row>
              <Row label="项目主页"><button type="button" className="link-inline" onClick={() => window.cloudPrint.openExternal(GITHUB_URL)}>{GITHUB_URL.replace('https://', '')} <ExternalLink size={12} /></button></Row>
              <Row label="问题反馈" hint={'当前版本 · 墨印 v'+APP_VERSION}><button type="button" className="link-inline" onClick={() => window.cloudPrint.openExternal(GITHUB_ISSUES_URL)}><Github size={13} /> 打开 GitHub Issue</button></Row>
              <Row label="取件标签" hint="设置纸质取件凭条，扫码上传请使用手机传输"><Button variant="ghost" size="sm" onClick={onOpenLabel}>设置取件标签</Button></Row>
              <Row label="数据目录"><code>%APPDATA%\moprint</code></Row>
              <p className="about-note">本项目完全免费，不包含广告、会员付费或远程账号绑定。打印机能力由 Windows 系统打印驱动提供；安装版会检查打印后台服务并创建用户数据目录。</p>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

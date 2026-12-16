import { useEffect } from 'react';
import { Download, X, ArrowUpCircle } from 'lucide-react';
import { Modal, Button } from './ui.jsx';

export function UpdateDialog({ info, onClose, onSkipVersion, onDisable, onOpenRelease }) {
  useEffect(() => {
    if (!info) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [info, onClose]);

  if (!info) return null;
  return (
    <Modal
      open={!!info}
      onClose={onClose}
      closeOnOverlay={false}
      title="发现新版本"
      subtitle={`当前 v${info.current} · 最新 v${info.latest}`}
      size="md"
      footer={(
        <>
          <span className="imposition-foot-note">更新会打开 GitHub Release 页面，下载后覆盖安装即可，配置与数据不受影响。</span>
          <div className="imposition-foot-actions">
            <Button variant="ghost" size="sm" onClick={onSkipVersion}>跳过此版本</Button>
            <Button variant="ghost" size="sm" onClick={onDisable}>不再检查更新</Button>
            <Button variant="primary" size="sm" icon={Download} onClick={onOpenRelease}>前往下载</Button>
          </div>
        </>
      )}
    >
      <div className="update-dialog">
        <div className="update-head">
          <ArrowUpCircle size={34} />
          <div>
            <b>{info.name || `v${info.latest}`}</b>
            {info.publishedAt ? <span>发布于 {new Date(info.publishedAt).toLocaleDateString('zh-CN')}</span> : null}
          </div>
        </div>
        {info.notes ? <pre className="update-notes">{info.notes}</pre> : <p className="update-empty">这个版本没有附带更新说明。</p>}
        <p className="update-tip">
          选择「跳过此版本」后不再提示 {info.latest}；如果之后又发布了更新的版本，还会再提示一次。
        </p>
      </div>
    </Modal>
  );
}

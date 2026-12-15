import { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, HelpCircle } from 'lucide-react';
import { Modal, Button, Select } from './ui.jsx';
import { SECURITY_QUESTIONS, makeCredential, makeAnswer, verifyAnswer, verifyPassword } from '../lib/security.js';

// mode: unlock | setup | manage
export function PasswordGate({ open, mode = 'unlock', security, onClose, onUnlock, onSave, allowSkip = false }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [answer1, setAnswer1] = useState('');
  const [answer2, setAnswer2] = useState('');
  const [q1, setQ1] = useState(SECURITY_QUESTIONS[0]);
  const [q2, setQ2] = useState(SECURITY_QUESTIONS[1]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const hasPassword = !!security?.credential?.hash;
  const qs = security?.questions || [];

  useEffect(() => {
    if (!open) return;
    setCurrent(''); setPassword(''); setConfirm(''); setAnswer1(''); setAnswer2('');
    setError(''); setRecovering(false); setNewPassword('');
    if (qs.length) { setQ1(qs[0]?.q || SECURITY_QUESTIONS[0]); setQ2(qs[1]?.q || SECURITY_QUESTIONS[1]); }
  }, [open]);

  async function savePassword() {
    if (hasPassword && !(await verifyPassword(current, security?.credential))) return setError('当前密码不对。');
    if (password.length < 4) return setError('新密码至少 4 位。');
    if (password !== confirm) return setError('两次输入的新密码不一致。');
    if (!answer1 || !answer2) return setError('请把两个安全问题都填上，方便忘记密码时找回。');
    setBusy(true);
    try {
      const credential = await makeCredential(password);
      const questions = [
        { q: q1, a: await makeAnswer(answer1) },
        { q: q2, a: await makeAnswer(answer2) },
      ];
      await onSave?.({ enabled: true, credential, questions, onboardingDone: true });
      onClose?.();
    } catch (err) { setError(err.message || '保存失败'); } finally { setBusy(false); }
  }

  async function unlock() {
    if (!password) return setError('请输入密码。');
    setBusy(true);
    try {
      if (!(await verifyPassword(password, security?.credential))) throw new Error('密码不对。');
      await onUnlock?.();
      onClose?.();
    } catch (err) { setError(err.message || '解锁失败'); } finally { setBusy(false); }
  }

  async function recover() {
    if (!answer1 || !answer2) return setError('请回答两个安全问题。');
    if (!newPassword || newPassword.length < 4) return setError('新密码至少 4 位。');
    setBusy(true);
    try {
      if (qs.length < 2) throw new Error('没有设置安全问题，无法找回。');
      if (!(await verifyAnswer(answer1, qs[0].a)) || !(await verifyAnswer(answer2, qs[1].a))) throw new Error('答案不对。');
      const credential = await makeCredential(newPassword);
      await onSave?.({ enabled: true, credential, questions: qs, onboardingDone: true });
      onClose?.();
    } catch (err) { setError(err.message || '找回失败'); } finally { setBusy(false); }
  }

  async function disable() {
    if (!(await verifyPassword(current, security?.credential))) return setError('请先输入当前密码。');
    await onSave?.({ enabled: false, credential: null, questions: [], onboardingDone: true });
    onClose?.();
  }

  const isUnlock = mode === 'unlock' && hasPassword && !recovering;
  const isManage = mode !== 'unlock' || !hasPassword;
  const title = isUnlock ? '需要密码' : mode === 'setup' ? '设置价格修改密码' : '价格修改密码';
  const subtitle = isUnlock
    ? '修改价格前需要输入密码；打印选项不需要。'
    : '密码用于保护单价、阶梯价、满额折扣和装订价格；打印选项不受影响。';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      subtitle={subtitle}
      footer={isUnlock ? (
        recovering ? (
          <>
            <span className="imposition-foot-note">回答正确后可重设密码</span>
            <div className="imposition-foot-actions">
              <Button variant="ghost" size="sm" onClick={() => setRecovering(false)}>返回</Button>
              <Button variant="primary" size="sm" onClick={recover} disabled={busy}>重设密码</Button>
            </div>
          </>
        ) : (
          <>
            <span className="imposition-foot-note">{hasPassword ? '忘记密码可用安全问题找回' : '尚未设置密码'}</span>
            <div className="imposition-foot-actions">
              <Button variant="ghost" size="sm" onClick={onClose}>取消</Button>
              {qs.length >= 2 ? <Button variant="ghost" size="sm" icon={HelpCircle} onClick={() => setRecovering(true)}>忘记密码</Button> : null}
              <Button variant="primary" size="sm" icon={KeyRound} onClick={unlock} disabled={busy}>解锁</Button>
            </div>
          </>
        )
      ) : (
        <>
          <span className="imposition-foot-note">{hasPassword ? '修改或关闭价格密码' : '建议设置，避免员工误改价格'}</span>
          <div className="imposition-foot-actions">
            {allowSkip ? <Button variant="ghost" size="sm" onClick={onClose}>以后再说</Button> : null}
            {hasPassword ? <Button variant="ghost" size="sm" onClick={disable} disabled={busy}>关闭密码</Button> : null}
            <Button variant="ghost" size="sm" onClick={onClose}>取消</Button>
            <Button variant="primary" size="sm" icon={ShieldCheck} onClick={savePassword} disabled={busy}>
              {hasPassword ? '保存新密码' : '保存并开启'}
            </Button>
          </div>
        </>
      )}
    >
      <div className="password-gate">
        {error ? <p className="password-error">{error}</p> : null}

        {isUnlock && !recovering ? (
          <label className="field">
            <span className="field-label">价格修改密码</span>
            <input className="control input" type="password" value={password} autoFocus
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') unlock(); }} />
          </label>
        ) : null}

        {recovering ? (
          <>
            <label className="field"><span className="field-label">{qs[0]?.q || SECURITY_QUESTIONS[0]}</span>
              <input className="control input" value={answer1} onChange={(e) => setAnswer1(e.target.value)} />
            </label>
            <label className="field"><span className="field-label">{qs[1]?.q || SECURITY_QUESTIONS[1]}</span>
              <input className="control input" value={answer2} onChange={(e) => setAnswer2(e.target.value)} />
            </label>
            <label className="field"><span className="field-label">新密码</span>
              <input className="control input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </label>
          </>
        ) : null}

        {isManage ? (
          <>
            {hasPassword ? (
              <label className="field"><span className="field-label">当前密码</span>
                <input className="control input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              </label>
            ) : null}
            <label className="field"><span className="field-label">新密码（至少 4 位）</span>
              <input className="control input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="field"><span className="field-label">确认新密码</span>
              <input className="control input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            <label className="field"><span className="field-label">安全问题 1</span>
              <Select value={q1} onChange={(e) => setQ1(e.target.value)}>
                {SECURITY_QUESTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
              </Select>
              <input className="control input" value={answer1} placeholder="答案" onChange={(e) => setAnswer1(e.target.value)} />
            </label>
            <label className="field"><span className="field-label">安全问题 2</span>
              <Select value={q2} onChange={(e) => setQ2(e.target.value)}>
                {SECURITY_QUESTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
              </Select>
              <input className="control input" value={answer2} placeholder="答案" onChange={(e) => setAnswer2(e.target.value)} />
            </label>
            <p className="field-hint">答案不区分大小写；忘记密码时用于重置。</p>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

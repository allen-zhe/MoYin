import { APP_VERSION } from '../lib/constants.js';
import { useState } from 'react';
import { Modal, Button } from './ui.jsx';
import { SECURITY_QUESTIONS, makeCredential, makeAnswer, verifyAnswer, verifyPassword, normalizeAnswer } from '../lib/security.js';

// The caller mounts a fresh gate for each request. A staff grant is one action only.
export function PasswordGate({open,mode,security,onClose,onUnlock,onSave,allowSkip}) {
  const has=!!security.enabled && !!security.credential?.hash;
  const questions=(security.questions||[]).filter(q=>q?.q && q.a?.hash);
  const [page,setPage]=useState(mode);
  const [current,setCurrent]=useState('');
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [staff,setStaff]=useState('');
  const [freeSwitch,setFreeSwitch]=useState(security.freeSchemeSwitch===true);
  const [remove,setRemove]=useState(false);
  const [index,setIndex]=useState(0);
  const [question,setQuestion]=useState(questions[0]?.q||'');
  const [answer,setAnswer]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const auth=page==='unlock'||page==='switch';
  const reset=page==='recover';
  const staffAllowed=page==='switch' && !!security.staff?.hash;
  function change(next){
    setPage(next);setError('');setAnswer('');setCurrent('');setPassword('');setConfirm('');setStaff('');setRemove(false);
  }
  async function submit(disable=false){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const requireValue=(ok,msg)=>{if(!ok)throw Error(msg)};
      if(auth){
        requireValue(current,'请输入密码');
        const employee=staffAllowed && await verifyPassword(current,security.staff);
        requireValue(employee || await verifyPassword(current,security.credential),'密码不正确');
        onUnlock();onClose();return;
      }
      if(reset){
        requireValue(normalizeAnswer(answer)&&await verifyAnswer(answer,questions[index]?.a),'答案不正确');
      }else if(has){
        requireValue(await verifyPassword(current,security.credential),'原老板密码不正确');
      }
      if(disable){
        await onSave({enabled:false,freeSchemeSwitch:false,credential:null,questions:[],staff:null,onboardingDone:true});
        onClose();return;
      }
      const replace=reset||!has||!!password||!!confirm;
      if(replace){
        requireValue(password.trim().length>=4,'老板密码至少 4 位');
        requireValue(password===confirm,'两次输入的密码不一致');
      }
      const credential=replace?await makeCredential(password):security.credential;
      let nextQuestions=questions, employee=security.staff||null;
      if(!reset){
        if(!questions.length || question!==questions[0].q || answer){
          requireValue(question.trim()&&normalizeAnswer(answer),'请填写自定义问题和答案，或从列表选择问题');
          nextQuestions=[{q:question.trim(),a:await makeAnswer(answer)}];
        }
        if(remove)employee=null;
        else if(staff){
          requireValue(staff.trim().length>=4,'员工密码至少 4 位');
          requireValue(!await verifyPassword(staff,credential),'员工密码不能与老板密码相同');
          employee=await makeCredential(staff);
        }
      }
      if(replace&&employee)requireValue(!await verifyPassword(password,employee),'老板密码不能与员工密码相同');
      await onSave({enabled:true,freeSchemeSwitch:reset?security.freeSchemeSwitch===true:freeSwitch,credential,questions:nextQuestions,staff:employee,onboardingDone:true});
      if(reset && (mode==='unlock'||mode==='switch'))onUnlock();
      onClose();
    }catch(e){setError(e.message||'保存失败')}finally{setBusy(false)}
  }
  const field=(label,value,set,type='password',placeholder='')=><label>{label}
    <input aria-label={label} className="control input" style={{width:'100%'}} type={type} value={value} autoComplete="off" maxLength={256}
      onChange={e=>set(e.target.value)} placeholder={placeholder}/></label>;
  return <Modal open={open} size="sm" title={reset?'重置老板密码':page==='switch'?'切换本单价格方案':auth?'老板验证':'价格权限'}
    subtitle={reset?'任选一道已有问题验证，无需原密码。':page==='switch'?'仅本次切换生效，不会解锁价格表。':'老板可管理价格表。员工仅可切换单个堆叠的方案。'}
    closeOnOverlay={false} onClose={()=>!busy&&onClose()}
    footer={<>
      {has&&questions.length>0&&!reset&&<Button disabled={busy} onClick={()=>change('recover')}>忘记密码</Button>}
      {has&&!auth&&!reset&&<Button disabled={busy} onClick={()=>submit(true)}>关闭保护</Button>}
      <Button disabled={busy} onClick={()=>reset?change(mode):onClose()}>{reset?'返回':allowSkip?'暂不设置':'取消'}</Button>
      <Button variant="primary" disabled={busy} onClick={()=>submit()}>{reset?'重置密码':auth?'确认':'保存'}</Button>
    </>}>
    <form className="password-gate" onSubmit={e=>{e.preventDefault();submit()}}>
      {error&&<p role="alert" className="password-error"><strong className="error-version">墨印 v{APP_VERSION}</strong> {error}</p>}
      {!reset&&has&&field(staffAllowed?'员工或老板密码':auth?'老板密码':'原老板密码',current,setCurrent)}
      {reset&&<>
        <label>选择找回问题<select className="control" value={index} onChange={e=>{setIndex(Number(e.target.value));setAnswer('')}}>
          {questions.map((q,i)=><option key={i} value={i}>{q.q}</option>)}</select></label>
        {field('找回答案',answer,setAnswer)}
      </>}
      {!auth&&<>
        {field('新老板密码',password,setPassword,'password',has&&!reset?'留空保持不变':'至少 4 位')}
        {field('确认老板密码',confirm,setConfirm)}
        {!reset&&<>
          <label>找回问题（可自定义）<input className="control input" style={{width:'100%'}} list="owner-questions" value={question} maxLength={120} placeholder="输入自定义问题，或选择预设" onChange={e=>setQuestion(e.target.value)}/></label>
          <datalist id="owner-questions">{SECURITY_QUESTIONS.map(q=><option key={q} value={q}/>)}</datalist>
          {field('答案',answer,setAnswer,'password',questions.length?'留空保留原问题和答案':'请填写不易猜到的答案')}
          <label style={{padding:'10px',borderRadius:10,background:'var(--accent-wash)'}}>
            <input type="checkbox" checked={freeSwitch} onChange={e=>{setFreeSwitch(e.target.checked);setStaff('');setRemove(false)}} /> 允许员工免密切换本单价格方案
            <small style={{display:'block',marginTop:5}}>仅限选择现有方案。总价表、单价和手机公开价格仍由老板管理。</small>
          </label>
          {!freeSwitch&&!remove&&field('员工密码（可选）',staff,setStaff,'password',security.staff?'留空保留员工密码':'未设置时仅老板可切换')}
          {!freeSwitch&&security.staff&&<label><input type="checkbox" checked={remove} onChange={e=>setRemove(e.target.checked)}/> 移除员工密码</label>}
        </>}
      </>}
      <button hidden type="submit"/>
    </form>
  </Modal>
}

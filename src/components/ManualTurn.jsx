import { Button } from './ui.jsx';
import { executePrint } from '../lib/print.js';

// 两个单面任务共用一次计价和一份回执，只有背面成功后才返回完整结果。
export async function sendManual(job,setTurnPaper,printer,batch,total){
  const {item,copies}=job;
  const pass=manualSide=>executePrint({...job,manualSide,item:{...item,devmode:'',duplex:'simplex'}});
  const front=await pass('front');
  if(!front?.ok || job.pages<2)return front;
  const side=await new Promise(resolve=>setTurnPaper({
    resolve,pages:job.pages,copies,edge:item.duplex,printer,
    batch,total,simulated:front.simulated
  }));
  if(!side)throw new Error('已停止，正面已提交，背面未打。本批未计费，请核对纸张后再操作。');
  try{
    const back=await pass(side);
    if(!back?.ok)throw new Error(back?.error||'背面未提交');
    return back;
  }catch(error){throw new Error('正面已提交，请核对背面队列，避免重复打印。'+error.message)}

}
export function ManualTurn({turnPaper,setTurnPaper}){
  return turnPaper && <div className="print-overlay" style={{animation:"none"}}>
        <div className="print-progress-card manual-turn" role="dialog" aria-modal="true" aria-label="翻纸确认">
          <h3>{turnPaper.simulated?'模拟 · ':''}正面已提交，请等待出纸完成</h3>
          <p>{turnPaper.printer} · 第 {turnPaper.batch}/{turnPaper.total} 批 · 共 {Math.ceil(turnPaper.pages/2)*turnPaper.copies} 张正文</p>
          <p>取出订单页，保留整批正文。沿{turnPaper.edge==='shortEdge'?'短边':'长边'}翻转，让打印机打印空白面，按实际进纸顺序选择。</p>
          {turnPaper.pages%2===1&&<p className="manual-note">每份末张也放回，背面会走空白页。请关闭驱动的跳过空白页。</p>}
          {[[ 'back','第一张先送入 · 背面正序'],['reverse','最后一张先送入 · 背面倒序'],[null,'停止本批，不打背面']].map(([side,text])=>
            <Button key={text} variant={side?'primary':'ghost'} onClick={()=>{setTurnPaper(null);turnPaper.resolve(side)}}>{text}</Button>)}
        </div>
      </div>;
}

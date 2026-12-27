<?php
/**
 * Plugin Name: Elmaged Elevator Engineering Suite
 * Description: Supplemental preliminary elevator kinematics, traction and manufacturer-reaction register. Not a certified lift design tool.
 * Version: 0.9.0
 * Author: Elmaged Engineering
 */
if (!defined('ABSPATH')) { exit; }

function elmaged_ees_shortcode() {
    ob_start(); ?>
    <section class="elmaged-ees" dir="rtl" lang="ar">
      <style>
      .elmaged-ees{max-width:100%;margin:18px auto;padding:20px;background:#101010;color:#f5f0e5;border:1px solid #b89442;border-radius:14px;font-family:Arial,sans-serif;box-sizing:border-box}
      .elmaged-ees h2,.elmaged-ees h3{color:#d8b45a;margin:0 0 12px}.elmaged-ees p{line-height:1.8}.elmaged-ees .ees-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
      .elmaged-ees label{display:block;font-size:14px;color:#e7d7ae}.elmaged-ees input,.elmaged-ees select{width:100%;margin-top:6px;padding:11px;border:1px solid #78622f;border-radius:7px;background:#202020;color:#fff;box-sizing:border-box}
      .elmaged-ees button{margin-top:16px;background:#c6a24a;color:#111;border:0;border-radius:8px;padding:12px 22px;font-weight:bold;cursor:pointer}.elmaged-ees .ees-results{margin-top:18px;padding:14px;background:#1b1b1b;border:1px solid #65532c;border-radius:9px;display:none}.elmaged-ees table{width:100%;border-collapse:collapse}.elmaged-ees td{padding:9px;border-bottom:1px solid #444}.elmaged-ees td:last-child{color:#f2d27a;font-weight:bold}.elmaged-ees .ees-note{font-size:13px;color:#d8c9a3}.elmaged-ees .ees-rail-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;padding:10px;margin:10px 0;border:1px solid #65532c;border-radius:8px}.elmaged-ees .ees-rail-row label{font-size:12px}.elmaged-ees .ees-rail-row input{padding:8px}
      </style>
      <h2>أداة الحسابات الأولية للمصاعد – المجد</h2>
      <p>أدخل بيانات المصعد للحصول على مؤشرات أولية للحركة والاتزان والقدرة. جميع النتائج تقديرية ولا تصلح وحدها لاعتماد التصميم أو التنفيذ.</p>
      <div class="ees-grid">
        <label>اسم المشروع<input type="text" data-f="project" placeholder="اسم المشروع"></label>
        <label>الحمولة المقننة (كجم)<input type="number" min="1" step="1" data-f="load" value="630"></label>
        <label>وزن الكابينة والتجهيزات (كجم)<input type="number" min="1" step="1" data-f="car" value="850"></label>
        <label>نسبة اتزان الثقل الموازن من الحمولة (%)<input type="number" min="0" max="100" step="1" data-f="balance" value="45"></label>
        <label>سرعة المصعد (م/ث)<input type="number" min="0.01" step="0.01" data-f="speed" value="1"></label>
        <label>التسارع/التباطؤ التصميمي (م/ث²)<input type="number" min="0.05" step="0.05" data-f="accel" value="0.7"></label>
        <label>مشوار المصعد (متر)<input type="number" min="0.1" step="0.1" data-f="travel" value="30"></label>
        <label>قطر طارة الجر (مم)<input type="number" min="1" step="1" data-f="sheave" value="400"></label>
        <label>عدد حبال التعليق<input type="number" min="1" max="20" step="1" data-f="ropes" value="4"></label>
        <label>قطر الحبل (مم)<input type="number" min="1" step="0.1" data-f="ropeDia" value="10"></label>
        <label>وزن المتر الطولي للحبل (كجم/م)<input type="number" min="0.01" step="0.01" data-f="ropeMass" value="0.35"></label>
        <label>قوة القطع الدنيا للحبل الواحد (كيلونيوتن) – من شهادة المصنع<input type="number" min="0.1" step="0.1" data-f="ropeBreak" value="50"></label>
        <label>نسبة التعليق<select data-f="reeving"><option value="1">1:1</option><option value="2">2:1</option></select></label>
        <label>كفاءة المحرك والدرايف والجر (%)<input type="number" min="1" max="100" step="1" data-f="eff" value="80"></label>
        <label>معامل القدرة PF<input type="number" min="0.1" max="1" step="0.01" data-f="pf" value="0.85"></label>
        <label>جهد التغذية (فولت)<input type="number" min="1" step="1" data-f="voltage" value="400"></label>
        <label>عدد وحدات الفرامل<input type="number" min="1" max="8" step="1" data-f="brakeCount" value="2"></label>
        <label>عزم الفرملة لكل وحدة (نيوتن.متر) – من المصنع<input type="number" min="0" step="1" data-f="brakeTorque" value=""></label>
        <label>شد الحبل الأعلى T1 (كيلونيوتن) – من بيانات المصنع<input type="number" min="0" step="0.01" data-f="tension1" value=""></label>
        <label>شد الحبل الأدنى T2 (كيلونيوتن) – من بيانات المصنع<input type="number" min="0" step="0.01" data-f="tension2" value=""></label>
        <label>معامل الاحتكاك μ – من المصنع/المعيار<input type="number" min="0" max="2" step="0.01" data-f="friction" value=""></label>
        <label>زاوية الالتفاف (درجة)<input type="number" min="0" max="360" step="1" data-f="wrap" value=""></label>
        <label>نوع مجرى الطارة<select data-f="groove"><option value="unknown">غير محدد</option><option value="u">U</option><option value="v">V</option><option value="undercut">Undercut</option></select></label>
        <label>كتلة ماكينة المصعد (كجم) – من المصنع<input type="number" min="0" step="1" data-f="machineMass" value=""></label>
        <label>عدد نقاط ارتكاز الماكينة<input type="number" min="1" max="16" step="1" data-f="machineSupports" value=""></label>
        <label>رد الفعل الرأسي الكلي للماكينة (كيلونيوتن) – من المصنع<input type="number" min="0" step="0.1" data-f="machineVertical" value=""></label>
        <label>رد الفعل الأفقي للماكينة (كيلونيوتن) – من المصنع<input type="number" min="0" step="0.1" data-f="machineHorizontal" value=""></label>
        <label>رد فعل حامل المرشدات لكل حامل (كيلونيوتن) – من المصنع<input type="number" min="0" step="0.1" data-f="railReaction" value=""></label>
        <label>رد فعل المصد لكل مصد (كيلونيوتن) – من المصنع<input type="number" min="0" step="0.1" data-f="bufferReaction" value=""></label>
        <label>عدد المصدات<input type="number" min="1" max="8" step="1" data-f="bufferCount" value=""></label>
        <label>مرجع بيانات الأحمال / رقم كتالوج المصنع<input type="text" data-f="reactionSource" placeholder="اسم المصنع / رقم المستند / الإصدار"></label>
      </div>
      <button type="button" data-calc>احسب المؤشرات الأولية</button>
      <div class="ees-results" aria-live="polite"><h3>نتائج الحساب</h3><div data-output></div><p class="ees-note">زمن الحركة يفترض تسارعًا وتباطؤًا ثابتين ومتماثلين دون توقفات أو زمن أبواب أو jerk؛ إذا كان المشوار قصيرًا يستخدم النموذج حركة مثلثية دون بلوغ السرعة القصوى. شد الحبال ونسبة قوة القطع إلى الشد تقدير ساكن مبسط لجانب الكابينة، لا يمثل معامل أمان كوديًا ولا يتحقق من توزيع الأحمال أو وزن الحبال الفعلي أو الاحتكاك أو التسارع أو الاهتزاز أو ظروف الطوارئ. طول وكتلة الحبال تقدير هندسي مبسط لمسار التعليق. القدرة والتيار تقدير بفرق الأوزان فقط ولا يشمل منحنى المحرك/الدرايف أو دورة التشغيل. لا تستخدم هذه النتائج لاختيار الحبل أو الطارة أو اعتماد المصعد.</p><button type="button" data-print>طباعة النتائج</button></div>
      <h3>بيانات الفرامل والجر</h3>
      <p class="ees-note">أدخل عزم كل وحدة فرملة والشدود ومعامل الاحتكاك وزاوية الالتفاف طبقًا لداتا شيت المصنع. تعرض الأداة مجموع عزوم الفرامل ونسبة الشد ونموذج كابستان النظري المبسط فقط؛ لا تحسب عزم الفرملة التصميمي المطلوب ولا تتحقق من الجر الفعلي. نموذج كابستان لا يمثل تأثير شكل المجرى أو القطع السفلي أو مرونة الحبل أو الاهتزاز.</p>
      <p class="ees-note">لا تُصدر الأداة حكم PASS/FAIL ولا تتحقق من معامل أمان الحبال أو الفرامل أو البراشوت أو المصدات. يلزم تحليل حالات التشغيل والطوارئ، بيانات المصنع، المعيار المعتمد ومراجعة مهندس مختص.</p>
      <h3>سجل الأحمال وردود الأفعال على المنشأ</h3>
      <p class="ees-note">أدخل ردود الأفعال الرأسية والأفقية للماكينة، أحمال حوامل المرشدات والمصدات كما وردت حرفيًا في مستندات المصنع. وزن الماكينة المحسوب من الكتلة هو وزن ساكن فقط. القسمة على عدد نقاط الارتكاز تعرض متوسطًا حسابيًا افتراضيًا لا يمثل توزيعًا إنشائيًا فعليًا. لا تستنتج الأداة أحمال المرشدات أو المصدات من الحمولة والسرعة، ولا تضيف معاملات صدمة أو زلازل أو حالات طوارئ. يلزم مخطط مواقع الارتكاز ومركز الثقل وتفاصيل التثبيت ومراجعة مهندس إنشائي.</p>
      <h3>سجل حالات التحميل وردود أفعال المصنع</h3>
      <p class="ees-note">كل صف يمثل حالة تحميل مستقلة. أدخل ردود الأفعال والقوى والعزوم كما وردت من مصنع المصعد أو مستند التحليل. لا تجمع الأداة الحالات المختلفة معًا ولا تستنتج ردود الأفعال الناقصة.</p>
      <div data-case-list></div>
      <button type="button" data-add-case>إضافة حالة تحميل</button>
      <h3>سجل مستقل لكل حامل مرشدات</h3>
      <p class="ees-note">سجّل كل حامل على حدة طبقًا لجدول المصنع: إحداثيات نقطة تأثير القوة (م)، مركبات القوة X/Y/Z (kN)، والعزوم المحلية حول النقطة (kN·m)، وحالة التحميل والمرجع. تحسب الأداة محصلة القوة ومركبات العزم المنقولة إلى نقطة الأصل من العلاقة M0 = Mlocal + r × F، بشرط أن تكون المحاور والإشارات والوحدات متطابقة في مستندات المشروع. لا تجمع الحوامل أو الحالات المختلفة تلقائيًا.</p>
      <div data-rail-list></div>
      <button type="button" data-add-rail>إضافة حامل مرشدات</button>
      <h3>سجل نقاط ارتكاز الماكينة والمصدات</h3>
      <p class="ees-note">سجل كل نقطة ارتكاز أو مصد منفردًا: الإحداثيات، مركبات رد الفعل، حالة التحميل، ومرجع المصنع. القيم تُعرض كما أُدخلت ولا يتم توزيع الحمل تلقائيًا.</p>
      <div data-support-list></div>
      <button type="button" data-add-support>إضافة نقطة ارتكاز / مصد</button>
    </section>
    <script>
    (function(){
      document.querySelectorAll('.elmaged-ees').forEach(function(root){
        var get=function(k){return Number(root.querySelector('[data-f="'+k+'"]').value)};
        var fmt=function(v,d){return Number.isFinite(v)?v.toFixed(d):'—'};
        var railList=root.querySelector('[data-rail-list]');
        var railIndex=0;
        var addRail=function(){
          railIndex++;
          var row=document.createElement('div');row.className='ees-rail-row';row.setAttribute('data-rail-row','');
          var fields=[['id','كود الحامل','R'+railIndex,'text'],['level','منسوب الحامل (م)','', 'number'],['x','إحداثي X (م)','', 'number'],['y','إحداثي Y (م)','', 'number'],['z','إحداثي Z (م)','', 'number'],['fx','قوة X (kN)','', 'number'],['fy','قوة Y (kN)','', 'number'],['fz','قوة Z (kN)','', 'number'],['mx','عزم محلي X (kN·m)','', 'number'],['my','عزم محلي Y (kN·m)','', 'number'],['mz','عزم محلي Z (kN·m)','', 'number'],['case','حالة التحميل','تشغيل / طوارئ / اختبار','text'],['source','مرجع المستند','', 'text']];
          fields.forEach(function(f){var label=document.createElement('label');label.textContent=f[1];var input=document.createElement('input');input.type=f[3];input.setAttribute('data-rail',f[0]);input.placeholder=f[2];if(f[3]==='number')input.step='0.01';label.appendChild(input);row.appendChild(label);});
          var remove=document.createElement('button');remove.type='button';remove.textContent='حذف هذا الحامل';remove.addEventListener('click',function(){row.remove();});row.appendChild(remove);railList.appendChild(row);
        };
        var caseList=root.querySelector('[data-case-list]');
        var caseIndex=0;
        var addCase=function(kind){
          caseIndex++;
          var row=document.createElement('div');row.className='ees-rail-row';row.setAttribute('data-case-row','');
          var fields=[['name','حالة التحميل',kind||'حالة '+caseIndex,'text'],['fx','رد الفعل X (kN)','','number'],['fy','رد الفعل Y (kN)','','number'],['fz','رد الفعل Z (kN)','','number'],['mx','العزم X (kN·m)','','number'],['my','العزم Y (kN·m)','','number'],['mz','العزم Z (kN·m)','','number'],['source','مرجع المصنع / المستند','','text']];
          fields.forEach(function(f){var label=document.createElement('label');label.textContent=f[1];var input=document.createElement('input');input.type=f[3];input.setAttribute('data-case',f[0]);input.placeholder=f[2];if(f[3]==='number')input.step='0.01';label.appendChild(input);row.appendChild(label);});
          var remove=document.createElement('button');remove.type='button';remove.textContent='حذف الحالة';remove.addEventListener('click',function(){row.remove();});row.appendChild(remove);caseList.appendChild(row);
        };
        ['كابينة فارغة','حمولة كاملة','تحميل لامركزي','توقف طارئ','اختبار'].forEach(addCase);
        root.querySelector('[data-add-case]').addEventListener('click',function(){addCase('حالة إضافية');});
        addRail();addRail();
        root.querySelector('[data-add-rail]').addEventListener('click',addRail);
        var supportList=root.querySelector('[data-support-list]');
        var supportIndex=0;
        var addSupport=function(){
          supportIndex++;
          var row=document.createElement('div');row.className='ees-rail-row';row.setAttribute('data-support-row','');
          var fields=[['kind','نوع النقطة','ارتكاز ماكينة / مصد','text'],['id','كود النقطة','S'+supportIndex,'text'],['x','إحداثي X (م)','','number'],['y','إحداثي Y (م)','','number'],['z','إحداثي Z (م)','','number'],['fx','رد فعل X (kN)','','number'],['fy','رد فعل Y (kN)','','number'],['fz','رد فعل Z (kN)','','number'],['case','حالة التحميل','تشغيل / طوارئ / اختبار','text'],['source','مرجع المصنع / المستند','','text']];
          fields.forEach(function(f){var label=document.createElement('label');label.textContent=f[1];var input=document.createElement('input');input.type=f[3];input.setAttribute('data-support',f[0]);input.placeholder=f[2];if(f[3]==='number')input.step='0.01';label.appendChild(input);row.appendChild(label);});
          var remove=document.createElement('button');remove.type='button';remove.textContent='حذف النقطة';remove.addEventListener('click',function(){row.remove();});row.appendChild(remove);supportList.appendChild(row);
        };
        root.querySelector('[data-add-support]').addEventListener('click',addSupport);
        addSupport();addSupport();
        root.querySelector('[data-calc]').addEventListener('click',function(){
          var load=get('load'),car=get('car'),bal=get('balance')/100,speed=get('speed'),accel=get('accel'),travel=get('travel'),sheave=get('sheave')/1000,ropes=get('ropes'),ropeDia=get('ropeDia')/1000,ropeMass=get('ropeMass'),ropeBreak=get('ropeBreak'),ratio=get('reeving'),eff=get('eff')/100,pf=get('pf'),voltage=get('voltage');
          var brakeCount=get('brakeCount'),brakeTorque=get('brakeTorque'),tension1=get('tension1'),tension2=get('tension2'),friction=get('friction'),wrap=get('wrap');
          var machineMass=get('machineMass'),machineSupports=get('machineSupports'),machineVertical=get('machineVertical'),machineHorizontal=get('machineHorizontal'),railReaction=get('railReaction'),bufferReaction=get('bufferReaction'),bufferCount=get('bufferCount');
          var vals=[load,car,bal,speed,accel,travel,sheave,ropes,ropeDia,ropeMass,ropeBreak,ratio,eff,pf,voltage,brakeCount];
          if(vals.some(function(v){return !Number.isFinite(v) || v<=0}) || bal>1 || eff>1 || pf>1 || !Number.isInteger(ropes) || !Number.isInteger(brakeCount) || brakeCount>8 || (brakeTorque!==0 && (!Number.isFinite(brakeTorque)||brakeTorque<0)) || (tension1!==0 && tension1<0) || (tension2!==0 && tension2<0) || (friction!==0 && (friction<0||friction>2)) || (wrap!==0 && (wrap<0||wrap>360))){alert('راجع المدخلات: القيم الأساسية موجبة، وعدد الحبال/وحدات الفرامل صحيح، والمدخلات الاختيارية ضمن حدودها.');return;}
          var cw=car+bal*load;
          var imbalance=Math.abs((car+load)-cw);
          var powerKW=(imbalance*9.80665*speed/eff)/1000;
          var current=powerKW*1000/(Math.sqrt(3)*voltage*pf);
          var rpm=(speed*ratio)/(Math.PI*sheave)*60;
          var ropeSpeed=speed*ratio;
          var accelDistance=speed*speed/accel;
          var accelTime=speed/accel;
          var motionTime=(travel>=accelDistance)?(travel/speed+accelTime):(2*Math.sqrt(travel/accel));
          var travelTime=travel/speed;
          var dd=sheave/ropeDia;
          var estimatedRopeLength=travel*ratio;
          var totalRopeMass=estimatedRopeLength*ropeMass*ropes;
          var carSideTension=(car+load)*9.80665/(ropes*ratio);
          var counterSideTension=cw*9.80665/(ropes*ratio);
          var indicativeRopeRatio=(ropeBreak*1000)/carSideTension;
          var brakeTotal=(brakeTorque>0)?brakeCount*brakeTorque:null;
          var tensionRatio=(tension1>0&&tension2>0)?tension1/tension2:null;
          var capstanRatio=(friction>0&&wrap>0)?Math.exp(friction*wrap*Math.PI/180):null;
          var machineWeight=(machineMass>0)?machineMass*9.80665/1000:null;
          var avgMachineSupport=(machineWeight!==null&&machineSupports>0&&Number.isInteger(machineSupports))?machineWeight/machineSupports:null;
          var bufferTotal=(bufferReaction>0&&bufferCount>0&&Number.isInteger(bufferCount))?bufferReaction*bufferCount:null;
          var railRows=[];
          root.querySelectorAll('[data-rail-row]').forEach(function(el,idx){
            var value=function(k){return el.querySelector('[data-rail="'+k+'"]').value;};
            var has=['level','x','y','z','fx','fy','fz','mx','my','mz'].some(function(k){return value(k)!=='';});
            if(value('id')||value('case')||value('source')||has){
              var required=['x','y','z','fx','fy','fz'];
              var complete=required.every(function(k){return value(k)!=='' && Number.isFinite(Number(value(k)));});
              var n=function(k){return Number(value(k));};
              var rx=complete?(n('y')*n('fz')-n('z')*n('fy')+(value('mx')===''?0:n('mx'))):null;
              var ry=complete?(n('z')*n('fx')-n('x')*n('fz')+(value('my')===''?0:n('my'))):null;
              var rz=complete?(n('x')*n('fy')-n('y')*n('fx')+(value('mz')===''?0:n('mz'))):null;
              var rf=complete?Math.sqrt(n('fx')*n('fx')+n('fy')*n('fy')+n('fz')*n('fz')):null;
              railRows.push(['حامل '+(idx+1)+' – '+(value('id')||'بدون كود'), 'الموقع (م): ('+[value('x')||'غير مدخل',value('y')||'غير مدخل',value('z')||'غير مدخل'].join(', ')+') | القوة (kN): ('+[value('fx')||'غير مدخل',value('fy')||'غير مدخل',value('fz')||'غير مدخل'].join(', ')+') | محصلة القوة: '+(complete?rf.toFixed(3)+' kN':'غير محسوبة – بيانات الموقع والقوة غير مكتملة')+' | العزم المحلي (kN·m): ('+[value('mx')||'غير مدخل',value('my')||'غير مدخل',value('mz')||'غير مدخل'].join(', ')+') | العزم عند الأصل r×F+M: '+(complete?'('+[rx.toFixed(3),ry.toFixed(3),rz.toFixed(3)].join(', ')+') kN·m':'غير محسوب – بيانات غير مكتملة')+' | الحالة: '+(value('case')||'—')+' | المرجع: '+(value('source')||'—')]);
            }
          });
          var rows=[['المشروع' ,root.querySelector('[data-f="project"]').value||'—'],['وزن الثقل الموازن النظري (كجم)',fmt(cw,1)],['فرق الكتلة النظري عند الحمولة الكاملة (كجم)',fmt(imbalance,1)],['زمن المشوار بسرعة ثابتة فقط – مرجع مبسط (ثانية)',fmt(travelTime,2)],['زمن حركة بتسارع/تباطؤ متماثل دون توقفات (ثانية)',fmt(motionTime,2)],['زمن التسارع للوصول للسرعة المحددة (ثانية)',fmt(accelTime,2)],['سرعة الحبل النظرية (م/ث)',fmt(ropeSpeed,2)],['سرعة دوران طارة الجر النظرية (دورة/دقيقة)',fmt(rpm,1)],['نسبة قطر الطارة إلى قطر الحبل D/d',fmt(dd,2)],['طول الحبل التقديري لكل مسار تعليق (م)',fmt(estimatedRopeLength,1)],['كتلة الحبال التقديرية الإجمالية (كجم)',fmt(totalRopeMass,1)],['شد ساكن مبسط لكل حبل – جانب الكابينة (نيوتن)',fmt(carSideTension,0)],['شد ساكن مبسط لكل حبل – جانب الثقل (نيوتن)',fmt(counterSideTension,0)],['نسبة قوة القطع إلى الشد الساكن المبسط',fmt(indicativeRopeRatio,2)],['قدرة الحركة التقديرية (كيلووات)',fmt(powerKW,2)],['تيار ثلاثي الأوجه التقديري (أمبير)',fmt(current,1)],['عدد الحبال المدخل',String(ropes)],['عدد وحدات الفرامل المدخل',String(brakeCount)],['مجموع عزم الفرامل الاسمي المدخل (نيوتن.متر)',brakeTotal===null?'لم يُدخل':fmt(brakeTotal,1)],['نسبة الشد T1/T2 من المدخلات',tensionRatio===null?'لم تُدخل الشدود':fmt(tensionRatio,3)],['نسبة الاحتكاك النظرية e^(μθ) – نموذج كابستان مبسط',capstanRatio===null?'لم تُدخل μ وزاوية الالتفاف':fmt(capstanRatio,3)],['نوع مجرى الطارة المدخل',root.querySelector('[data-f=\"groove\"]')?root.querySelector('[data-f=\"groove\"] option:checked').textContent:'—'],['وزن الماكينة الساكن من الكتلة المدخلة (كيلونيوتن)',machineWeight===null?'لم تُدخل الكتلة':fmt(machineWeight,2)],['متوسط الوزن الساكن الحسابي لكل نقطة ارتكاز (كيلونيوتن)',avgMachineSupport===null?'غير محسوب – أدخل الكتلة وعدد الارتكازات':fmt(avgMachineSupport,2)],['رد الفعل الرأسي للماكينة من المصنع (كيلونيوتن)',machineVertical>0?fmt(machineVertical,2):'لم يُدخل'],['رد الفعل الأفقي للماكينة من المصنع (كيلونيوتن)',machineHorizontal>0?fmt(machineHorizontal,2):'لم يُدخل'],['رد فعل حامل المرشدات لكل حامل من المصنع (كيلونيوتن)',railReaction>0?fmt(railReaction,2):'لم يُدخل'],['رد فعل المصد الواحد من المصنع (كيلونيوتن)',bufferReaction>0?fmt(bufferReaction,2):'لم يُدخل'],['مجموع ردود أفعال المصدات المدخلة (كيلونيوتن)',bufferTotal===null?'غير محسوب – أدخل رد الفعل وعدد المصدات':fmt(bufferTotal,2)],['مرجع مستندات ردود الأفعال',root.querySelector('[data-f=\"reactionSource\"]').value||'لم يُدخل']];
          root.querySelectorAll('[data-case-row]').forEach(function(el,idx){
            var value=function(k){return el.querySelector('[data-case="'+k+'"]').value;};
            var any=['fx','fy','fz','mx','my','mz','source'].some(function(k){return value(k)!=='';});
            if(value('name')||any){
              var parts=['fx','fy','fz','mx','my','mz'].map(function(k){return value(k)===''?'غير مدخل':value(k);});
              rows.push(['حالة تحميل مستقلة '+(idx+1), (value('name')||'بدون اسم')+' | ردود الأفعال والقوى X/Y/Z (kN): '+parts.slice(0,3).join(' / ')+' | العزوم X/Y/Z (kN·m): '+parts.slice(3).join(' / ')+' | المرجع: '+(value('source')||'غير مدخل')+' | لا تُجمع مع أي حالة أخرى']);
            }
          });
          railRows.forEach(function(r){rows.push(r);});
          root.querySelectorAll('[data-support-row]').forEach(function(el,idx){
            var value=function(k){return el.querySelector('[data-support="'+k+'"]').value;};
            var fields=['x','y','z','fx','fy','fz'];
            if(fields.some(function(k){return value(k)!=='';}) || value('source') || value('case') || value('id')){
              rows.push(['نقطة ارتكاز / مصد '+(idx+1), 'النوع: '+(value('kind')||'—')+' | الكود: '+(value('id')||'—')+' | الموقع X/Y/Z (م): '+['x','y','z'].map(function(k){return value(k)===''?'غير مدخل':value(k)}).join(' / ')+' | رد الفعل X/Y/Z (kN): '+['fx','fy','fz'].map(function(k){return value(k)===''?'غير مدخل':value(k)}).join(' / ')+' | الحالة: '+(value('case')||'—')+' | المرجع: '+(value('source')||'—')+' | لا يتم جمعها مع نقاط أو حالات أخرى']);
            }
          });
          var esc=function(v){return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;')};
          var html='<table>'+rows.map(function(r){return '<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td></tr>';}).join('')+'</table>';
          root.querySelector('[data-output]').innerHTML=html;root.querySelector('.ees-results').style.display='block';
        });
        root.querySelector('[data-print]').addEventListener('click',function(){window.print();});
      });
    })();
    </script>
    <?php return ob_get_clean();
}
add_shortcode('elmaged_elevator_engineering_suite','elmaged_ees_shortcode');

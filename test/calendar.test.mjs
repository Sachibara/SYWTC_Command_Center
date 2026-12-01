import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLaunchCalendar} from '../src/calendar.js';
test('launch calendar shows inclusive dates across months, overlapping launches and edit permissions',()=>{
 const doc=new JSDOM('<button id="calendarPrev"></button><button id="calendarNext"></button><button id="calendarToday"></button><div id="calendarMonth"></div><div id="calendarGrid"></div><p id="calendarStatus"></p>').window.document;
 let selected, created;
 const render=createLaunchCalendar(doc,id=>selected=id,date=>created=date,new Date(2026,10,1));
 const rows=[{id:'a',name:'Workshop',phase:'Open',start:'2026-11-30',end:'2026-12-02'},{id:'b',name:'Summit',phase:'Planning',start:'2026-12-01',end:'2026-12-01'}];
 render(rows,true);
 assert.equal(doc.querySelectorAll('.calendar-launch').length,1);
 doc.querySelector('.calendar-launch').click();assert.equal(selected,'a');
 doc.querySelector('.calendar-day').click();assert.equal(created,'2026-11-01');
 doc.querySelector('#calendarNext').click();assert.equal(doc.querySelectorAll('.calendar-launch').length,3);
 render(rows,false);assert.equal(doc.querySelector('.calendar-day'),null);
 render(null,false);assert.match(doc.querySelector('#calendarStatus').textContent,/unavailable/);
 doc.defaultView.close();
});

test('today follows the viewer across time zones, midnight and the year boundary', () => {
  const previousZone = process.env.TZ;
  const dom = new JSDOM('<button id="calendarPrev"></button><button id="calendarNext"></button><button id="calendarToday"></button><div id="calendarMonth"></div><div id="calendarGrid"></div><p id="calendarStatus"></p>', {pretendToBeVisual:true});
  try {
    process.env.TZ = 'America/Los_Angeles';
    let instant = '2027-01-01T02:00:00Z';
    const doc = dom.window.document;
    const render = createLaunchCalendar(doc,()=>{},()=>{},()=>new Date(instant));
    const current = () => doc.querySelector('[aria-current="date"]')?.textContent;
    render([],false);
    assert.equal(current(),'31');
    assert.match(doc.getElementById('calendarMonth').textContent,/December 2026/);
    process.env.TZ = 'Asia/Manila';
    dom.window.dispatchEvent(new dom.window.Event('focus'));
    assert.equal(current(),'1');
    assert.match(doc.getElementById('calendarMonth').textContent,/January 2027/);
    instant = '2027-01-01T16:00:00Z';
    doc.dispatchEvent(new dom.window.Event('visibilitychange'));
    assert.equal(current(),'2');
    doc.getElementById('calendarPrev').click();
    assert.equal(current(),undefined);
    doc.getElementById('calendarToday').click();
    assert.equal(current(),'2');
  } finally {
    dom.window.close();
    if(previousZone === undefined) delete process.env.TZ; else process.env.TZ=previousZone;
  }
});

import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:1000}});
try {
 await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
 const drawer=page.locator('.outline-drawer');
 const initial=await drawer.boundingBox();
 assert.ok(Math.abs(initial.height-320)<1 && Math.abs(initial.width-244.8)<1);
 const drag=async (locator,dy)=>{const r=await locator.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2,r.y+r.height/2+dy,{steps:8});await page.mouse.up();};
 await drag(page.locator('.outline-drawer-head .panel-title'),-90);
 let rect=await drawer.boundingBox();assert.ok(Math.abs(rect.y-initial.y+90)<2);
 await page.setViewportSize({width:1440,height:800});
 await page.waitForFunction(()=> Math.abs(document.querySelector('.outline-drawer').getBoundingClientRect().height-256)<1);
 await page.setViewportSize({width:1440,height:1000});
 await page.waitForFunction(()=> Math.abs(document.querySelector('.outline-drawer').getBoundingClientRect().height-320)<1);
 await drag(page.getByRole('separator',{name:'Resize contents height'}),130);
 rect=await drawer.boundingBox();assert.ok(Math.abs(rect.height-initial.height-130)<2);
 await page.reload();const restored=await drawer.boundingBox();assert.ok(Math.abs(restored.y-rect.y)<2);assert.ok(Math.abs(restored.height-rect.height)<2);
 const openSettings = async () => {
   await page.getByRole('button',{name:'Open Desk controls'}).hover();
   await page.getByRole('button',{name:'外观调整',exact:true}).click();
   await page.locator('.paper-settings summary').click();
 };
 const resetLayout = async () => {
   await openSettings();
   await page.getByRole('button',{name:'恢复 Contents 默认布局'}).click();
 };
 await resetLayout();
 const reset=await drawer.boundingBox();
 assert.ok(Math.abs(reset.y-initial.y)<2 && Math.abs(reset.height-initial.height)<2);
 await page.getByLabel('Contents 宽度',{exact:true}).fill('320');
 await page.getByLabel('Contents 高度',{exact:true}).fill('400');
 await page.waitForTimeout(350);
 const configured=await drawer.boundingBox();console.log(configured);assert.ok(Math.abs(configured.width-320)<2);assert.ok(Math.abs(configured.height-400)<2);
 await page.reload();const saved=await drawer.boundingBox();assert.ok(Math.abs(saved.width-320)<2);assert.ok(Math.abs(saved.height-400)<2);
 await resetLayout();
 await page.waitForFunction(()=> Math.abs(document.querySelector('.outline-drawer').getBoundingClientRect().width-244.8)<1);
 assert.ok(Math.abs((await drawer.boundingBox()).height-initial.height)<1);
 console.log('PASS Contents drag, resize, settings width/height and persistence');
}finally{await browser.close();}

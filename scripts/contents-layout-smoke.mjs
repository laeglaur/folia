import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:1000}});
try {
 await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
 const drawer=page.locator('.outline-drawer');
 const initial=await drawer.boundingBox();
 const drag=async (locator,dy)=>{const r=await locator.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2,r.y+r.height/2+dy,{steps:8});await page.mouse.up();};
 await drag(page.locator('.outline-drawer-head .panel-title'),-90);
 let rect=await drawer.boundingBox();assert.ok(Math.abs(rect.y-initial.y+90)<2);
 await drag(page.getByRole('separator',{name:'Resize contents height'}),130);
 rect=await drawer.boundingBox();assert.ok(Math.abs(rect.height-initial.height-130)<2);
 await page.reload();const restored=await drawer.boundingBox();assert.ok(Math.abs(restored.y-rect.y)<2);assert.ok(Math.abs(restored.height-rect.height)<2);
 await page.getByRole('button',{name:'Reset contents layout'}).click();const reset=await drawer.boundingBox();assert.ok(Math.abs(reset.y-initial.y)<2);assert.ok(Math.abs(reset.height-initial.height)<2);
 console.log('PASS Contents drag, resize, persistence and reset');
}finally{await browser.close();}

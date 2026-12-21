import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
try {
 const page=await browser.newPage();
 const url=process.env.APP_URL ?? 'http://127.0.0.1:5173';
 await page.goto(url);
 const id=await page.locator('article.block').first().getAttribute('id');
 await page.setViewportSize({width:340,height:220});
 await page.goto(url+'?card='+id);
 await page.locator('.card-window-page').waitFor({timeout:4000});
 for(const [x,y,edge] of [[7,100,'West'],[333,100,'East'],[170,7,'North'],[170,213,'South'],[12,12,'NorthWest'],[328,12,'NorthEast'],[12,208,'SouthWest'],[328,208,'SouthEast']]){
   assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.dataset.edge,[x,y]),edge);
 }
 await page.getByLabel('Close pinned card').click({trial:true,timeout:2000});
 await page.locator('.card-mode-editor').click({timeout:2000});
 await page.locator('.card-window-grip').dblclick({position:{x:120,y:15}});
 assert.equal(await page.locator('.card-resize-edge').count(),0);
 console.log('PASS eight edges, close, editor and collapse');
} finally {await browser.close();}

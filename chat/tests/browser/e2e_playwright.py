"""
Сквозной (E2E) тест в реальном браузере Chromium: два/три пользователя одновременно.
Проверяет: вход, доставку сообщений в реальном времени, экранирование HTML (XSS), индикатор «печатает»,
присутствие, редактирование/удаление, создание комнаты, поиск, админ-панель, блокировку (разрыв WS),
мобильную вёрстку и режим гостя. Сохраняет скриншоты в SHOTS_DIR.

Запуск (нужен pip install playwright && playwright install chromium):
    1) npm run seed        (на чистой БД; либо DB_PATH=./data/e2e.db npm run seed)
    2) PORT=3100 npm start (в другом терминале; Windows: $env:PORT=3100; npm start)
    3) python tests/browser/e2e_playwright.py
Переменные: BASE_URL (по умолчанию http://localhost:3100), CHROMIUM_PATH (необязательно), SHOTS_DIR.
"""
import os
import asyncio
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE_URL','http://localhost:3100')
SHOTS=os.environ.get('SHOTS_DIR','./e2e-shots')
os.makedirs(SHOTS,exist_ok=True)
LAUNCH={'args':['--no-sandbox']}
if os.environ.get('CHROMIUM_PATH'): LAUNCH['executable_path']=os.environ['CHROMIUM_PATH']
async def login(ctx, user, pw):
    page = await ctx.new_page()
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
    await page.goto(BASE)
    await page.fill('#username', user); await page.fill('#password', pw)
    await page.click('button[type=submit]')
    await page.wait_for_selector('.chat')
    return page, errors
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        ca = await b.new_context(viewport={'width':1280,'height':800}, locale='ru-RU')
        cb = await b.new_context(viewport={'width':1280,'height':800}, locale='ru-RU')
        pg = await ca.new_page(); await pg.goto(BASE); await pg.wait_for_selector('.auth-card')
        await pg.screenshot(path=SHOTS+'/01-login.png'); await pg.close()
        a, ea = await login(ca,'alice','Alice12345')
        bb, eb = await login(cb,'bob','Bob123456')
        await a.wait_for_selector('.msg'); await bb.wait_for_selector('.msg')
        await a.fill('textarea[aria-label="Текст сообщения"]', 'Тест реального времени <b>не жирный</b>')
        await a.keyboard.press('Enter')
        await bb.wait_for_selector('text=Тест реального времени', timeout=5000)
        html = await bb.inner_html('.messages')
        assert '<b>' not in html, 'XSS: HTML interpreted'
        print('realtime OK, XSS escaped OK')
        await a.wait_for_timeout(2300)
        await a.type('textarea[aria-label="Текст сообщения"]', 'пишу...')
        await bb.wait_for_selector('.typing:has-text("alice печатает")', timeout=4000)
        print('typing OK')
        await a.fill('textarea[aria-label="Текст сообщения"]', '')
        txt = await a.inner_text('ul.online')
        assert 'alice' in txt and 'bob' in txt, txt
        print('presence OK')
        await bb.fill('textarea[aria-label="Текст сообщения"]', 'Ответ от Боба')
        await bb.keyboard.press('Enter')
        await a.wait_for_selector('text=Ответ от Боба')
        await a.screenshot(path=SHOTS+'/02-chat.png')
        own = a.locator('.msg.own').last
        await a.locator('.msg.own').first.hover()
        await a.locator('.msg.own').first.locator('button[aria-label="Редактировать сообщение"]').click()
        await a.fill('.edit-area', 'Отредактированное сообщение'); await a.keyboard.press('Enter')
        await bb.wait_for_selector('text=Отредактированное сообщение', timeout=4000)
        await bb.wait_for_selector('.edited')
        print('edit propagated OK')
        await a.locator('.msg.own').first.hover()
        await a.locator('.msg.own').first.locator('button[aria-label="Удалить сообщение"]').click()
        await a.click('.modal .btn.danger')
        await bb.wait_for_selector('text=Отредактированное сообщение', state='detached', timeout=4000)
        print('delete propagated OK')
        await a.click('#new-room'); await a.fill('#room-name','Тестовая комната'); await a.fill('#room-desc','Создана в E2E')
        await a.click('.modal button[type=submit]')
        await a.wait_for_selector('.main-title h2:has-text("Тестовая комната")')
        await bb.wait_for_selector('.rooms >> text=Тестовая комната', timeout=4000)
        await a.screenshot(path=SHOTS+'/03-newroom.png')
        print('room create + live list OK')
        await a.click('a:has-text("# Общий")'); await a.wait_for_selector('.msg')
        await a.click('button:has-text("Поиск")'); await a.fill('.searchbar input','курсов')
        await a.wait_for_timeout(700)
        n = await a.locator('.msg').count(); print('search results', n)
        await a.screenshot(path=SHOTS+'/04-search.png')
        await a.click('button:has-text("Профиль")'); await a.wait_for_selector('.modal')
        await a.screenshot(path=SHOTS+'/05-profile.png'); await a.keyboard.press('Escape')
        cc = await b.new_context(viewport={'width':1280,'height':800}, locale='ru-RU')
        adm, ec = await login(cc,'admin','Admin12345')
        await adm.click('a:has-text("Админка")'); await adm.wait_for_selector('.table tbody tr')
        await adm.screenshot(path=SHOTS+'/06-admin.png')
        await adm.locator('tr:has-text("bob")').locator('button:has-text("Заблокировать")').click()
        await adm.click('.modal .btn.danger')
        await bb.wait_for_selector('.auth-card', timeout=6000)
        print('ban kicks user OK')
        await adm.locator('tr:has-text("bob")').locator('button:has-text("Разблокировать")').click()
        cm = await b.new_context(viewport={'width':390,'height':780}, locale='ru-RU', is_mobile=True, has_touch=True)
        m, em = await login(cm,'alice','Alice12345'); await m.wait_for_selector('.msg')
        await m.screenshot(path=SHOTS+'/07-mobile.png')
        await m.click('.burger'); await m.wait_for_timeout(400)
        await m.screenshot(path=SHOTS+'/08-mobile-menu.png')
        cg = await b.new_context(viewport={'width':1280,'height':800}, locale='ru-RU')
        g = await cg.new_page(); await g.goto(BASE+'/#/chat'); await g.wait_for_selector('.msg'); 
        assert await g.locator('textarea').count()==0
        await g.screenshot(path=SHOTS+'/09-guest.png'); print('guest read-only OK')
        print('console errors:', ea+eb+ec+em)
        await b.close()
asyncio.run(main())

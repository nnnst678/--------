"""
Съёмка скриншотов ключевых сценариев (регистрация, CRUD сообщений и комнат, поиск, профиль,
админ-панель, блокировка, мобильная версия, гость) в каталог SHOTS_DIR (по умолчанию ./screenshots).
Запуск: на чистой БД выполнить `npm run seed`, `PORT=3100 npm start`, затем
    python tests/browser/capture_screenshots.py
Переменные: BASE_URL, SHOTS_DIR, CHROMIUM_PATH (необязательно).
"""
import asyncio, os
from playwright.async_api import async_playwright

BASE = os.environ.get('BASE_URL', 'http://localhost:3100')
SHOTS = os.environ.get('SHOTS_DIR', './screenshots')
os.makedirs(SHOTS, exist_ok=True)
LAUNCH = {'args': ['--no-sandbox']}
if os.environ.get('CHROMIUM_PATH'):
    LAUNCH['executable_path'] = os.environ['CHROMIUM_PATH']
INPUT = 'textarea[aria-label="Текст сообщения"]'


async def new_page(b, w=1280, h=800, **kw):
    ctx = await b.new_context(viewport={'width': w, 'height': h}, locale='ru-RU', **kw)
    return await ctx.new_page()


async def login(b, user, pw, **kw):
    page = await new_page(b, **kw)
    await page.goto(BASE)
    await page.fill('#username', user)
    await page.fill('#password', pw)
    await page.click('button[type=submit]')
    await page.wait_for_selector('.chat')
    return page


async def shot(page, name):
    await page.wait_for_timeout(250)
    await page.screenshot(path=f'{SHOTS}/{name}.png')
    print('saved', name)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)

        pg = await new_page(b)
        await pg.goto(BASE)
        await pg.wait_for_selector('.auth-card')
        await shot(pg, '01-login')
        await pg.click('a:has-text("Регистрация")')
        await pg.fill('#username', 'student')
        await pg.fill('#password', 'abc')
        await pg.fill('#confirm', 'abc')
        await pg.click('button[type=submit]')
        await pg.wait_for_selector('.auth-form .btn.primary')
        await pg.fill('#password', 'Student2026')
        await pg.fill('#confirm', 'Student2026')
        await pg.fill('#username', 'student')
        await shot(pg, '02-register-form')
        await pg.click('button[type=submit]')
        await pg.wait_for_selector('.chat')
        await shot(pg, '03-after-registration')
        await pg.close()

        a = await login(b, 'alice', 'Alice12345')
        bb = await login(b, 'bob', 'Bob123456')
        await a.wait_for_selector('.msg')
        await bb.wait_for_selector('.msg')
        await bb.wait_for_selector('.status-dot.online')
        await a.fill(INPUT, 'Привет! Это тестовое сообщение для проверки реального времени.')
        await a.keyboard.press('Enter')
        await bb.wait_for_selector('text=для проверки реального времени')
        await a.wait_for_timeout(2300)
        await a.type(INPUT, 'Сейчас допишу ещё...')
        await bb.wait_for_selector('.typing:has-text("alice печатает")', timeout=4000)
        await shot(bb, '04-chat-realtime-bob')
        await a.fill(INPUT, '')
        await shot(a, '05-chat-alice')
        mine = a.locator('.msg.own').last
        await mine.hover()
        await mine.locator('button[aria-label="Редактировать сообщение"]').click()
        await a.fill('.edit-area', 'Привет! Это отредактированное сообщение.')
        await shot(a, '06-message-edit')
        await a.keyboard.press('Enter')
        await bb.wait_for_selector('text=отредактированное сообщение')
        await shot(bb, '07-message-edited-at-other-user')
        mine = a.locator('.msg.own').last
        await mine.hover()
        await mine.locator('button[aria-label="Удалить сообщение"]').click()
        await shot(a, '08-message-delete-confirm')
        await a.click('.modal .btn.danger')
        await bb.wait_for_selector('text=отредактированное сообщение', state='detached')

        await a.click('#new-room')
        await a.fill('#room-name', 'Курсовая работа')
        await a.fill('#room-desc', 'Обсуждение курсовых проектов')
        await shot(a, '09-room-create-form')
        await a.click('.modal button[type=submit]')
        await a.wait_for_selector('.main-title h2:has-text("Курсовая работа")')
        await bb.wait_for_selector('.rooms >> text=Курсовая работа')
        await shot(bb, '10-room-created-visible-to-others')
        await a.click('button:has-text("Изменить")')
        await a.fill('#room-desc', 'Обсуждение курсовых проектов и сроков сдачи')
        await shot(a, '11-room-edit-form')
        await a.click('.modal button[type=submit]')
        await a.wait_for_selector('.main-title p:has-text("сроков сдачи")')
        await shot(a, '12-room-edited')
        await a.click('.room-actions button:has-text("Удалить")')
        await shot(a, '13-room-delete-confirm')
        await a.click('.modal .btn.danger')
        await bb.wait_for_selector('.rooms >> text=Курсовая работа', state='detached')

        await a.click('a:has-text("# Общий")')
        await a.wait_for_selector('.msg')
        await a.click('button:has-text("Поиск")')
        await a.fill('.searchbar input', 'курсов')
        await a.wait_for_timeout(700)
        await shot(a, '14-message-search')
        await a.click('button:has-text("Профиль")')
        await a.wait_for_selector('.modal')
        await shot(a, '15-profile')
        await a.keyboard.press('Escape')

        adm = await login(b, 'admin', 'Admin12345')
        await adm.click('a:has-text("Админка")')
        await adm.wait_for_selector('.table tbody tr')
        await shot(adm, '16-admin-panel')
        await adm.locator('tr:has-text("bob")').locator('button:has-text("Заблокировать")').click()
        await shot(adm, '17-admin-ban-confirm')
        await adm.click('.modal .btn.danger')
        await bb.wait_for_selector('.auth-card', timeout=6000)
        await shot(adm, '18-admin-user-banned')
        await shot(bb, '19-banned-user-logged-out')
        await adm.locator('tr:has-text("bob")').locator('button:has-text("Разблокировать")').click()

        mctx = await b.new_context(viewport={'width': 390, 'height': 780}, locale='ru-RU', is_mobile=True, has_touch=True)
        mp = await mctx.new_page()
        await mp.goto(BASE)
        await mp.fill('#username', 'alice')
        await mp.fill('#password', 'Alice12345')
        await mp.click('button[type=submit]')
        await mp.wait_for_selector('.msg')
        await shot(mp, '20-mobile-chat')
        await mp.click('.burger')
        await shot(mp, '21-mobile-menu')
        g = await new_page(b)
        await g.goto(BASE + '/#/chat')
        await g.wait_for_selector('.msg')
        await shot(g, '22-guest-read-only')
        await b.close()

asyncio.run(main())

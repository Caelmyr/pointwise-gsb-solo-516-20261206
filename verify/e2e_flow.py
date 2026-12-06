#!/usr/bin/env python3
# Full browser walkthrough for the Freeze Pan brief.
# Run: python3 verify/e2e_flow.py   (uses /opt/pointwise-env Playwright if present)
#
# The headless Chromium in this image stops delivering a page's 11th download
# event (browser-side throttle), so the walkthrough uses separate pages per
# charge/station -- which is exactly the brief's "save, reopen on another page"
# workflow. Each page stays well under the threshold.
import json
import os
import pathlib
import sys

POINTWISE = '/opt/pointwise-env/site-packages'
if os.path.isdir(POINTWISE) and POINTWISE not in sys.path:
    sys.path.insert(0, POINTWISE)
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pointwise-env/browsers')

from playwright.sync_api import sync_playwright  # noqa: E402

BASE = 'http://127.0.0.1:8000/'
DL = pathlib.Path('/tmp/fp-e2e/dl')
SHOT = pathlib.Path('/tmp/fp-e2e/shots')
DL.mkdir(parents=True, exist_ok=True)
SHOT.mkdir(parents=True, exist_ok=True)
for old in DL.glob('*'):
    old.unlink()

CHECKS = []
CONSOLE_ERRORS = []
DOWNLOADS_PER_PAGE = {}


def check(name, condition, detail=''):
    CHECKS.append((name, bool(condition), detail))
    print(('PASS ' if condition else 'FAIL ') + name + (f' :: {detail}' if detail else ''))


def attach(page, tag):
    page.on('console', lambda m: CONSOLE_ERRORS.append(f'[{tag}] console.{m.type}: {m.text}') if m.type == 'error' else None)
    page.on('pageerror', lambda e: CONSOLE_ERRORS.append(f'[{tag}] pageerror: {e}'))


def wait_status(page, needle, timeout=10000):
    page.wait_for_function(
        "(n) => document.getElementById('status').textContent.includes(n)",
        arg=needle, timeout=timeout)


def status_error(page):
    return page.locator('#status').get_attribute('data-error')


def download(page, tag, selector, filename, timeout=20000):
    key = id(page)
    DOWNLOADS_PER_PAGE[key] = DOWNLOADS_PER_PAGE.get(key, 0) + 1
    assert DOWNLOADS_PER_PAGE[key] <= 9, f'{tag}: too many downloads on one page ({DOWNLOADS_PER_PAGE[key]})'
    with page.expect_download(timeout=timeout) as info:
        page.click(selector)
    d = info.value
    path = DL / filename
    d.save_as(str(path))
    return path, d.suggested_filename


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def png_ok(path):
    return path.read_bytes()[:8] == b'\x89PNG\r\n\x1a\n'


def set_limits(page, energy, salt, water):
    page.fill('#energy', str(energy))
    page.fill('#salt', str(salt))
    page.fill('#water', str(water))
    page.wait_for_timeout(120)


def option_count(page):
    return page.locator('#options .option').count()


def adopt_option(page, temp_text, screen_text):
    page.locator('.option', has_text=f'{temp_text}° · {screen_text}').locator('button').click()
    wait_status(page, 'Arrangement adopted')


def cup_rows(page):
    return [r.locator('td').all_inner_texts() for r in page.locator('#cup-rows tr').all()]


def new_page(context, tag):
    page = context.new_page()
    attach(page, tag)
    page.goto(BASE, wait_until='networkidle')
    page.wait_for_selector('#mount')
    return page


def export_first_chill(page, tag, key, salt_text, ice_text, energy_text):
    """Mount one charge, run its real first chill, export the three required
    artifacts plus the source archive and ledger."""
    page.select_option('#stock', key)
    page.click('#mount')
    page.click('#first')
    wait_status(page, f'recorded for {key.capitalize()}')
    row = page.locator('#phase-rows tr').nth(1).inner_text()
    check(f'{tag}: first-chill row numbers', ice_text in row and salt_text in row and energy_text in row, row)
    p, sug = download(page, tag, '#old', f'{tag}-temperature.png')
    check(f'{tag}: original-temperature PNG', png_ok(p), sug)
    p, _ = download(page, tag, '#image', f'{tag}-phase.png')
    check(f'{tag}: physical phase PNG', png_ok(p))
    p, _ = download(page, tag, '#liquidus-png', f'{tag}-liquidus.png')
    check(f'{tag}: liquidus PNG', png_ok(p))
    p, _ = download(page, tag, '#phase-csv', f'{tag}-source-phase.csv')
    csv_text = p.read_text()
    check(f'{tag}: source/phase CSV', csv_text.splitlines()[0].startswith('stage,temperature') and
          'First chill' in csv_text and '-3' in csv_text, csv_text.splitlines()[1])
    p, sug = download(page, tag, '#save', f'{tag}-first.json')
    pack = read_json(p)
    check(f'{tag}: source archive downloads as freeze-pan-source.json and verifies shape',
          sug == 'freeze-pan-source.json' and pack['kind'] == 'source' and pack['data']['key'] == key and
          pack['data']['first']['phase']['temperature'] == -3, sug)
    p, _ = download(page, tag, '#ledger-csv', f'{tag}-ledger-first.csv')
    check(f'{tag}: first-chill ledger CSV', 'First chill energy (0 to -3)' in p.read_text())
    return pack


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--no-sandbox', '--disable-gpu'])
        context = browser.new_context(viewport={'width': 1360, 'height': 1700}, accept_downloads=True)

        # ---- Page 1a: Dune first chill + all its exports ------------------
        pd = new_page(context, 'dune-page')
        dune_pack = export_first_chill(pd, 'dune', 'dune', '0.5', '3.333333', '12.666667')
        check('dune archive exact ice', abs(dune_pack['data']['first']['phase']['ice'] - 10 / 3) < 1e-9)
        pd.screenshot(path=str(SHOT / 'p1a-dune-first.png'), full_page=True)

        # ---- Page 1b: Shoal first chill + all its exports -----------------
        ps = new_page(context, 'shoal-page')
        shoal_pack = export_first_chill(ps, 'shoal', 'shoal', '0.8', '\t0\t', '6')
        check('shoal archive zero ice', shoal_pack['data']['first']['phase']['ice'] == 0)
        check('temperature sheets are the same -3 temperature image bytes-class',
              (DL / 'dune-temperature.png').stat().st_size == (DL / 'shoal-temperature.png').stat().st_size,
              f"dune={(DL/'dune-temperature.png').stat().st_size} shoal={(DL/'shoal-temperature.png').stat().st_size}")
        check('physical phase charts differ because amounts differ',
              (DL / 'dune-phase.png').stat().st_size != (DL / 'shoal-phase.png').stat().st_size)
        ps.screenshot(path=str(SHOT / 'p1b-shoal-first.png'), full_page=True)

        # ---- Page 1c: both records in one session ledger + resume --------
        pl = new_page(context, 'ledger-page')
        pl.click('#mount')  # default Dune
        pl.click('#first')
        wait_status(pl, 'recorded for Dune')
        pl.select_option('#stock', 'shoal')
        pl.click('#mount')
        pl.click('#first')
        wait_status(pl, 'recorded for Shoal')
        cards = pl.locator('.charge-card')
        check('session ledger keeps two charge cards', cards.count() == 2)
        check('dune card shows real ice', 'Real first chill to −3' in cards.nth(0).inner_text() and
              '3.333333' in cards.nth(0).inner_text())
        check('shoal card shows zero ice', 'pure ice 0' in cards.nth(1).inner_text())
        cards.nth(0).locator('button').click()
        wait_status(pl, 'Resumed the same real Dune')
        check('resume Dune restores the same first record',
              'Dune mounted' in pl.locator('#stock-id').inner_text() and
              '3.333333 pure ice' in pl.locator('#phase-note').inner_text())
        pl.screenshot(path=str(SHOT / 'p1c-ledger-resume.png'), full_page=True)

        # ---- Page 1d: the DEFAULT work order via countertop self-select ---
        p0 = new_page(context, 'default-page')
        p0.click('#mount')
        p0.click('#first')
        wait_status(p0, 'recorded for Dune')
        check('default limits are the seeded 18 / 0.014 / 0',
              p0.locator('#energy').input_value() == '18' and
              p0.locator('#salt').input_value() == '0.014' and p0.locator('#water').input_value() == '0')
        p0.click('#auto')
        wait_status(p0, 'Countertop self-selected')
        adopted = p0.locator('.option.adopted')
        check('default self-select adopts the max-water non-dominated -7 Press order',
              adopted.count() == 1 and '-7° · Press screen' in adopted.inner_text(),
              adopted.inner_text() if adopted.count() else 'none')
        p0.click('#cool')
        wait_status(p0, 'Actual continued cooling recorded')
        drow = p0.locator('#phase-rows tr').last.inner_text()
        check('default -7 chill energy 15.619048 (328/21)', '-7°' in drow and '15.619048' in drow, drow)
        p, sug = download(p0, 'default-page', '#save', 'default-cooled.json')
        dpack = read_json(p)
        check('default cooled source saved at -7 press setup',
              dpack['data']['setup'] == {'temperature': -7, 'screen': 'press'} and
              dpack['data']['afterCooling']['phase']['temperature'] == -7, sug)
        p0.click('#split')
        wait_status(p0, 'separation complete; shared seal')
        dnote = p0.locator('#cake-note').inner_text()
        check('default cake: water 7.378571, salt 0.006731, total energy 17.619048',
              '7.378571' in dnote and '0.006731' in dnote and '17.619048' in dnote and
              'Press screen energy 2' in dnote, dnote)
        p, _ = download(p0, 'default-page', '#cake-csv', 'default-cake.csv')
        check('default cake CSV press row', p.read_text().splitlines()[1].startswith('press,'))
        p, _ = download(p0, 'default-page', '#ledger-csv', 'default-ledger.csv')
        dledger = p.read_text()
        check('default ledger work-order 17.619047619 and chain 30.2857142857',
              'Work-order energy (continued cooling + screen)' in dledger and
              '17.619047619' in dledger and '30.2857142857' in dledger and
              'salt residual 0; water residual 0' in dledger)
        p0.screenshot(path=str(SHOT / 'p1d-default-order.png'), full_page=True)

        # ---- Page 2: reopen the Dune first export, probe infeasible, ----
        # ---- adopt the strict 16/0.006 -> -6 press order and cool ---------
        p2 = new_page(context, 'strict-page')
        p2.set_input_files('#open', str(DL / 'dune-first.json'))
        wait_status(p2, 're-verified source')
        check('p2 reopened Dune first source', p2.locator('#stock').input_value() == 'dune' and
              p2.locator('#energy').input_value() == '18' and status_error(p2) != 'true')

        set_limits(p2, 12, 0.006, 6.8)
        p2.wait_for_function("document.getElementById('options-note').textContent.includes('No arrangement meets')")
        check('infeasible order (12/0.006/water6.8) has zero options', option_count(p2) == 0,
              p2.locator('#options-note').inner_text())
        p2.click('#auto')
        wait_status(p2, 'No arrangement meets the three limits')
        check('self-select on infeasible order reports the block', status_error(p2) == 'true')
        # First-chill export must come back exactly as saved.
        p2.set_input_files('#open', str(DL / 'dune-first.json'))
        wait_status(p2, 're-verified source')
        dfirst_again = read_json(DL / 'dune-first.json')
        check('Dune first-chill file unchanged and reopenable after probe',
              abs(dfirst_again['data']['first']['phase']['ice'] - 10 / 3) < 1e-9)

        set_limits(p2, 16, 0.006, 0)
        p2.wait_for_function("document.querySelectorAll('#options .option').length === 3")
        titles = [o.inner_text() for o in p2.locator('#options .option').all()]
        check('strict frontier is exactly three pressed options',
              len(titles) == 3 and all(('Press screen' in t and ('-4°' in t or '-5°' in t or '-6°' in t)) for t in titles),
              ' | '.join(t.splitlines()[0] for t in titles))
        adopt_option(p2, '-6', 'Press screen')
        check('adopted -6 press marked', p2.locator('.option.adopted').count() == 1 and
              'Adopted ✓' in p2.locator('.option.adopted button').inner_text())
        check('work state ready', '-6°' in p2.locator('#work-state').inner_text() and
              'Press screen' in p2.locator('#work-state').inner_text())
        p2.click('#cool')
        wait_status(p2, 'Actual continued cooling recorded')
        last_cool = p2.locator('#phase-rows tr').last.inner_text()
        check('order chill row: -6 and incremental energy 12.666667',
              p2.locator('#phase-rows tr').count() == 3 and '-6°' in last_cool and '12.666667' in last_cool, last_cool)
        check('limits and cool lock after actual cooling',
              p2.locator('#energy').is_disabled() and p2.locator('#salt').is_disabled() and
              p2.locator('#water').is_disabled() and p2.locator('#cool').is_disabled())
        p, sug = download(p2, 'strict-page', '#save', 'dune-strict-cooled.json')
        cooled = read_json(p)
        check('cooled source saved after continued cooling',
              cooled['kind'] == 'source' and cooled['data']['afterCooling']['phase']['temperature'] == -6 and
              cooled['data']['setup'] == {'temperature': -6, 'screen': 'press'} and cooled['data']['cake'] is None, sug)
        p2.screenshot(path=str(SHOT / 'p2-strict-cooled.png'), full_page=True)

        # ---- Page 3: reopen cooled record on another page, separate, ----
        # ---- export cake/ledger/seal, then take first cups at 3 stations --
        p3 = new_page(context, 'cake-page')
        p3.set_input_files('#open', str(DL / 'dune-strict-cooled.json'))
        wait_status(p3, 're-verified source')
        check('p3 cooled record: split enabled, cool locked',
              p3.locator('#split').is_enabled() and p3.locator('#cool').is_disabled())
        p3.click('#split')
        wait_status(p3, 'separation complete; shared seal')
        cake_note = p3.locator('#cake-note').inner_text()
        check('cake note reconciles water 6.893333 / salt 0.005769 / energy 14.666667',
              '6.893333' in cake_note and '0.005769' in cake_note and '14.666667' in cake_note and
              'Press screen' in cake_note, cake_note)
        sep_row = p3.locator('#phase-rows tr').last.inner_text()
        sep_norm = ' '.join(sep_row.split())
        check('separation ledger row present', 'Separate · Press screen' in sep_norm and
              '0.266667' in sep_norm and '0.04' in sep_norm and sep_norm.endswith('2'), sep_norm)
        p, _ = download(p3, 'cake-page', '#cake-csv', 'strict-cake.csv')
        cake_csv = p.read_text()
        check('cake CSV keeps runoff salt/water columns and press row',
              'runoff_mass,runoff_salt,runoff_water' in cake_csv.splitlines()[0] and
              cake_csv.splitlines()[1].startswith('press,'))
        p, _ = download(p3, 'cake-page', '#ledger-csv', 'strict-ledger.csv')
        ledger = p.read_text()
        check('ledger CSV reconciles every operation',
              'Work-order energy (continued cooling + screen)' in ledger and '14.6666666667' in ledger and
              'salt residual 0; water residual 0' in ledger)
        p, sug = download(p3, 'cake-page', '#seal', 'shared-seal.json')
        check('seal filename is FP hash', bool(sug) and sug.startswith('FP-') and sug.endswith('.json'), sug)
        seal_pack = read_json(p)
        seal_id = seal_pack['data']['id']
        check('shared seal is the Dune -6 press cake',
              seal_pack['kind'] == 'seal' and seal_id == sug[:-5] and
              abs(seal_pack['data']['run']['cake']['saltFraction'] - 3 / 520) < 1e-9, seal_id)

        def first_cup_station(station, filename, expect_salt, fail_fragment=None):
            p3.select_option('#station', station)
            p3.click('#arm')
            p3.click('#cup')
            wait_status(p3, 'Cup 1 actually taken')
            rows = cup_rows(p3)
            check(f'{station}: first cup measured with salt {expect_salt}',
                  len(rows) == 1 and expect_salt in rows[0][5], str(rows[0]))
            badges = p3.locator('#cup-rows .badge').all_inner_texts()
            check(f'{station}: first-cup badge real', badges and badges[0] in ('Pass cup 1', 'Reject cup 1'), str(badges))
            check(f'{station}: verdict pending after one cup', p3.locator('#verdict').inner_text() == 'Pending')
            fl = p3.locator('#first-failure')
            if fail_fragment:
                check(f'{station}: first failing cup identified', fail_fragment in fl.inner_text() and
                      fl.get_attribute('data-fail') == 'true', fl.inner_text())
            else:
                check(f'{station}: failure line non-failing/pending',
                      fl.get_attribute('data-fail') in ('pending', 'false'), fl.inner_text())
            p, _ = download(p3, 'cake-page', '#receiver-save', filename)
            pack = read_json(p)
            check(f'{station}: receiver-1 archive shares seal {seal_id}',
                  pack['kind'] == 'receiver' and pack['data']['seal']['id'] == seal_id and
                  len(pack['data']['cups']) == 1, filename)

        first_cup_station('even', 'seal-even-1.json', '0.005769')
        first_cup_station('pockets', 'seal-pockets-1.json', '0.016071', 'First actual failing cup: cup 1')
        pf = p3.locator('#first-failure').inner_text()
        check('pockets failure cites measured 0.016071 over 0.006', '0.016071' in pf and '0.006' in pf, pf)
        first_cup_station('hood', 'seal-hood-1.json', '0.005769')
        check('hood button announces covered second cup',
              'Record covered cup 2 (unread)' in p3.locator('#cup').inner_text())
        for station, salt in [('even', '0.005769'), ('pockets', '0.016071'), ('hood', '0.005769')]:
            p3.select_option('#station', station)
            p3.click('#arm')
            rows = cup_rows(p3)
            check(f'in-session {station} reading column retained', len(rows) == 1 and salt in rows[0][5])
        p3.screenshot(path=str(SHOT / 'p3-three-first-cups.png'), full_page=True)

        # ---- Pages 4-6: reopen each first-cup record on another page ------
        def continue_station(filename, station, final_csv, expect_verdict, row_salts, hood_covered=False):
            page = new_page(context, 'reopen-' + station)
            page.set_input_files('#open', str(DL / filename))
            wait_status(page, 're-verified receiver')
            check(f'{station}: reopened measured first record',
                  page.locator('#station').input_value() == station and len(cup_rows(page)) == 1 and
                  status_error(page) != 'true')
            card0 = page.locator('.charge-card').nth(0).inner_text()
            check(f'{station}: source card replays the finished -6 press chain',
                  '→ -6° Press screen' in card0 and '0.005769' in card0, card0.replace('\n', ' '))
            page.click('#cup')
            if hood_covered:
                wait_status(page, 'covered and stays an empty pending reading')
            else:
                wait_status(page, 'Cup 2 actually taken')
            rows = cup_rows(page)
            check(f'{station}: two cup rows', len(rows) == 2, str(rows))
            for i, salt in enumerate(row_salts):
                if salt is None:
                    check(f'{station}: covered cup {i+1} keeps empty columns + pending badge',
                          rows[i][1] == '—' and rows[i][5] == '—' and 'Covered' in rows[i][6], str(rows[i]))
                else:
                    check(f'{station}: cup {i+1} salt {salt}', salt in rows[i][5], str(rows[i]))
            verdict = page.locator('#verdict').inner_text()
            check(f'{station}: verdict = {expect_verdict}', verdict == expect_verdict, verdict)
            p, _ = download(page, 'reopen-' + station, '#receiver-csv', final_csv)
            lines = p.read_text().strip().splitlines()
            check(f'{station}: CSV has header + exactly two cup rows',
                  lines[0].startswith('seal,station,cup,') and len(lines) == 3)
            p, _ = download(page, 'reopen-' + station, '#receiver-save', filename.replace('-1.json', '-final.json'))
            final_pack = read_json(p)
            check(f'{station}: final archive two cups, same seal',
                  final_pack['kind'] == 'receiver' and len(final_pack['data']['cups']) == 2 and
                  final_pack['data']['seal']['id'] == seal_id)
            page.screenshot(path=str(SHOT / f'reopen-{station}.png'), full_page=True)
            return page

        pe = continue_station('seal-even-1.json', 'even', 'even-final.csv', 'Accepted',
                              ['0.005769', '0.005769'])
        check('even final failure line reports all-pass',
              pe.locator('#first-failure').get_attribute('data-fail') == 'false' and
              'No cup exceeds 0.006' in pe.locator('#first-failure').inner_text())

        pp = continue_station('seal-pockets-1.json', 'pockets', 'pockets-final.csv', 'Rejected',
                               ['0.016071', '0.001974'])
        pf2 = pp.locator('#first-failure').inner_text()
        check('pockets final keeps cup 1 as first actual failure',
              'cup 1' in pf2 and pp.locator('#first-failure').get_attribute('data-fail') == 'true', pf2)
        check('pockets CSV marks both cups measured', (DL / 'pockets-final.csv').read_text().count('measured') == 2)

        ph = continue_station('seal-hood-1.json', 'hood', 'hood-final.csv', 'Pending',
                              ['0.005769', None], hood_covered=True)
        last = (DL / 'hood-final.csv').read_text().strip().splitlines()[-1].split(',')
        check('hood CSV last row: seven empty measurement fields then unread',
              last[3:10] == ['', '', '', '', '', '', ''] and last[10] == 'unread', str(last))

        # ---- Page 7: reopen a finished receiver record; values re-check --
        p7 = new_page(context, 'final-reopen')
        p7.set_input_files('#open', str(DL / 'seal-pockets-final.json'))
        wait_status(p7, 're-verified receiver')
        check('finished pockets record reopens with Rejected + cup1 failure',
              p7.locator('#verdict').inner_text() == 'Rejected' and
              'cup 1' in p7.locator('#first-failure').inner_text())
        p7.screenshot(path=str(SHOT / 'p7-final-reopen.png'), full_page=True)

        browser.close()

    failed = [c for c in CHECKS if not c[1]]
    report = {'total': len(CHECKS), 'passed': len(CHECKS) - len(failed), 'failed': len(failed),
              'checks': [{'name': n, 'ok': ok, 'detail': d} for n, ok, d in CHECKS],
              'console_errors': CONSOLE_ERRORS, 'downloads_per_page': DOWNLOADS_PER_PAGE}
    pathlib.Path('/tmp/fp-e2e/e2e-report.json').write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f"\nE2E SUMMARY: {report['passed']}/{report['total']} passed; console errors: {len(CONSOLE_ERRORS)}")
    for e in CONSOLE_ERRORS:
        print('CONSOLE', e)
    if failed or CONSOLE_ERRORS:
        print('E2E FAILED')
        sys.exit(1)
    print('E2E OK')


if __name__ == '__main__':
    main()

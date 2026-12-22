import { describe, expect, it } from 'vitest'
import { appDefaults, masterTables } from '../../../src/data/appData'
import { expandPlan } from '../../../src/domain/plan/bands/index'
import { carGoalTemplate, homeGoalTemplate } from '../../../src/domain/plan/defaults'
import { causeSubject } from '../../../src/features/home/causeText'
import { ownerNames } from '../../../src/features/shared/goalNames'
import { makePlan } from '../../domain/plan/planFixtures'

const base = makePlan().baseYearMonth
const car = (id: string) => carGoalTemplate(appDefaults, base, id)
const home = (id: string) => homeGoalTemplate(appDefaults, base, id)

describe('同じ種類のカードが 2 枚あるときの名前（T44）', () => {
  it('車・家は 2 枚以上のときだけ順を添える（オフのカードも数える）', () => {
    const one = ownerNames({ children: [], goals: [car('c1'), home('h1')] })
    expect([one.get('c1'), one.get('h1')]).toEqual(['車', '家'])

    const two = ownerNames({
      children: [],
      goals: [car('c1'), home('h1'), { ...car('c2'), enabled: false }, home('h2')],
    })
    expect(['c1', 'c2', 'h1', 'h2'].map((id) => two.get(id))).toEqual([
      '車（1台目）',
      '車（2台目）',
      '家（1軒目）',
      '家（2軒目）',
    ])
  })

  it('段の理由に出る帯の名前にも同じ順を添える', () => {
    const labels = (ids: string[]) =>
      expandPlan(makePlan({ goals: ids.map(car) }), appDefaults, masterTables)
        .filter((band) => ids.includes(band.goalId))
        .map((band) => band.label)
    expect(labels(['c1'])).toContain('車の維持費')
    expect(labels(['c1', 'c2'])).toEqual(
      expect.arrayContaining(['車の維持費（1台目）', '車の維持費（2台目）']),
    )
    // 順を添えても、お金の名前に「の費用」を重ねない
    expect(causeSubject({ label: '車の維持費（2台目）', change: 'start', monthlyDelta: 1 })).toBe(
      '車の維持費（2台目）',
    )
  })
})

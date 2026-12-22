/**
 * 政令指定都市の区 → 市の対応（T38）。
 *
 * 作り方は架空の一覧で固定し、実際の団体コードの一覧（`data/municipality/codes.json`）からは
 * 20 の政令指定都市の区がそろって市に結び付くことを確かめる。
 */

import { describe, expect, it } from 'vitest'
import municipalityCodesJson from '../../src/data/municipality/codes.json'
import {
  buildDesignatedCityWardTable,
  taxMunicipalityOf,
} from '../../src/domain/designatedCityWard'

describe('buildDesignatedCityWardTable：架空の一覧', () => {
  // 架空の自治体（`.claude/rules/dummy-values.md`）
  const codes = {
    '99100': { prefecture: '架空県', name: '甲市' },
    '99101': { prefecture: '架空県', name: '甲市東区' },
    '99102': { prefecture: '架空県', name: '甲市西区' },
    '99200': { prefecture: '架空県', name: '乙町' },
    '99300': { prefecture: '別架空県', name: '甲市' },
    '99301': { prefecture: '別架空県', name: '甲市南区' },
    '99401': { prefecture: '架空県', name: '丙区' },
  }

  it('区を同じ県の市に結び付ける。同じ名前の市が別の県にあっても取り違えない', () => {
    expect(buildDesignatedCityWardTable(codes)).toEqual({
      '99101': '99100',
      '99102': '99100',
      '99301': '99300',
    })
  })

  it('市の名前で始まらない区（東京の特別区のような区）は入れない', () => {
    expect(buildDesignatedCityWardTable(codes)['99401']).toBeUndefined()
  })

  it('空の一覧なら空の対応', () => {
    expect(buildDesignatedCityWardTable({})).toEqual({})
  })
})

describe('buildDesignatedCityWardTable：総務省の団体コードの一覧', () => {
  const table = buildDesignatedCityWardTable(municipalityCodesJson.values)
  const codes: Readonly<Record<string, { name: string; prefecture: string }>> =
    municipalityCodesJson.values

  it('札幌市中央区は札幌市、大阪市北区は大阪市、堺市堺区は堺市に結び付く', () => {
    expect(codes['01101']?.name).toBe('札幌市中央区')
    expect(table['01101']).toBe('01100')
    expect(codes['27127']?.name).toBe('大阪市北区')
    expect(table['27127']).toBe('27100')
    expect(codes['27141']?.name).toBe('堺市堺区')
    expect(table['27141']).toBe('27140')
  })

  it('結び付く先は 20 の政令指定都市で、どれも「市」', () => {
    const cities = new Set(Object.values(table))
    expect(cities.size).toBe(20)
    for (const city of cities) {
      expect(codes[city]?.name.endsWith('市')).toBe(true)
    }
  })

  it('一覧の「〇〇市〇〇区」はすべて市に結び付き、東京都の特別区は入らない', () => {
    const wardNames = Object.entries(codes).filter(([, entry]) => /市.+区$/.test(entry.name))
    expect(Object.keys(table).sort()).toEqual(wardNames.map(([code]) => code).sort())
    expect(table['13101']).toBeUndefined()
  })
})

describe('taxMunicipalityOf', () => {
  const table = { '99101': '99100' }

  it('区なら市のコード、それ以外はそのまま', () => {
    expect(taxMunicipalityOf('99101', table)).toBe('99100')
    expect(taxMunicipalityOf('99100', table)).toBe('99100')
    expect(taxMunicipalityOf('99001', table)).toBe('99001')
  })
})

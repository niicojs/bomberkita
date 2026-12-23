import { describe, expect, it } from 'vite-plus/test';
import {
  PLAYER_COLORS,
  ROOM_CODE_ALPHABET,
  cleanName,
  isEmoteId,
  isInputDir,
  isValidColor,
  isValidName,
  isValidRoomCode,
  normalizeRoomCode,
  oppositeDir,
  sanitizeName,
} from './protocol.ts';

describe('Pseudo', () => {
  it('accepte les prénoms accentués, espaces et ponctuation autorisée', () => {
    for (const name of ['Kita', 'Élise', 'Jean-Luc', "L'ami", 'K1ta_2', 'Zoé 75']) {
      expect(isValidName(name), name).toBe(true);
    }
  });

  it('refuse les pseudos trop courts, trop longs ou avec des caractères interdits', () => {
    for (const name of ['', 'ab', 'a'.repeat(13), '<script>', 'Kita😀', 'Kita;Fou', '   ']) {
      expect(isValidName(name), name).toBe(false);
    }
  });

  it('nettoie les espaces et caractères de contrôle', () => {
    expect(cleanName('  Kita    Fou  ')).toBe('Kita Fou');
    expect(cleanName('Kita\u0000Fou')).toBe('KitaFou');
    expect(sanitizeName('  Kita  ')).toBe('Kita');
    expect(sanitizeName('x')).toBeNull();
    expect(sanitizeName(42)).toBeNull();
  });
});

describe('Codes de salon', () => {
  it('utilise un alphabet sans caractères ambigus', () => {
    expect(ROOM_CODE_ALPHABET).not.toContain('I');
    expect(ROOM_CODE_ALPHABET).not.toContain('O');
    expect(ROOM_CODE_ALPHABET).not.toContain('0');
    expect(ROOM_CODE_ALPHABET).not.toContain('1');
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(ROOM_CODE_ALPHABET.length);
  });

  it('valide et normalise les codes', () => {
    expect(normalizeRoomCode('  abcd ')).toBe('ABCD');
    expect(isValidRoomCode('ABCD')).toBe(true);
    expect(isValidRoomCode('WXYZ')).toBe(true);
    expect(isValidRoomCode('abcd')).toBe(false);
    expect(isValidRoomCode('AB0D')).toBe(false);
    expect(isValidRoomCode('ABC')).toBe(false);
    expect(isValidRoomCode('ABCDE')).toBe(false);
    expect(isValidRoomCode(null)).toBe(false);
  });
});

describe('Couleurs, directions et émotes', () => {
  it('expose six couleurs de joueur valides', () => {
    expect(PLAYER_COLORS).toHaveLength(6);
    expect(new Set(PLAYER_COLORS.map((color) => color.hex)).size).toBe(6);
    expect(new Set(PLAYER_COLORS.map((color) => color.label)).size).toBe(6);
  });

  it('valide les indices de couleur', () => {
    for (let index = 0; index < 6; index++) expect(isValidColor(index)).toBe(true);
    for (const value of [-1, 6, 1.5, '1', null, Number.NaN]) {
      expect(isValidColor(value)).toBe(false);
    }
  });

  it('gère les directions opposées et les entrées', () => {
    expect(oppositeDir(0)).toBe(2);
    expect(oppositeDir(1)).toBe(3);
    expect(oppositeDir(2)).toBe(0);
    expect(oppositeDir(3)).toBe(1);
    expect(isInputDir(-1)).toBe(true);
    expect(isInputDir(0)).toBe(true);
    expect(isInputDir(3)).toBe(true);
    expect(isInputDir(4)).toBe(false);
    expect(isInputDir('0')).toBe(false);
  });

  it('reconnaît les quatre émotes', () => {
    for (const id of ['gg', 'laugh', 'angry', 'oops']) expect(isEmoteId(id)).toBe(true);
    for (const value of ['GG', 'grr', '', null, 1]) expect(isEmoteId(value)).toBe(false);
  });
});

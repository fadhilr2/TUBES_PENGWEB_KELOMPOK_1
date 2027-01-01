import { describe, expect, test } from 'vitest';
import { filterServices, sortServices, validatePriceRange } from './catalog';

const users = [
  { id: 'u1', name: 'Sari Dewi' },
  { id: 'u2', name: 'Rizky Aditya' },
];

function makeService(id, overrides = {}) {
  return {
    id,
    ownerId: 'u1',
    title: `Jasa ${id}`,
    description: 'Deskripsi jasa',
    category: 'desain',
    location: 'Bandung',
    rating: 4,
    packages: [{ price: 50000 }],
    ...overrides,
  };
}

describe('validatePriceRange', () => {
  test('mengembalikan string kosong untuk rentang harga yang valid', () => {
    // Arrange
    const minimum = '20000';
    const maximum = '100000';

    // Act
    const message = validatePriceRange(minimum, maximum);

    // Assert
    expect(message).toBe('');
  });

  test('menolak harga minimum yang lebih besar dari harga maksimum', () => {
    // Arrange
    const minimum = '150000';
    const maximum = '50000';

    // Act
    const message = validatePriceRange(minimum, maximum);

    // Assert
    expect(message).toBe('Harga minimum tidak boleh melebihi harga maksimum.');
  });

  test('menolak harga negatif atau bukan angka', () => {
    // Arrange
    const negative = ['-5000', ''];
    const notNumber = ['', 'abc'];

    // Act
    const negativeMessage = validatePriceRange(...negative);
    const notNumberMessage = validatePriceRange(...notNumber);

    // Assert
    expect(negativeMessage).toBe('Harga harus berupa angka 0 atau lebih.');
    expect(notNumberMessage).toBe('Harga harus berupa angka 0 atau lebih.');
  });

  test('menganggap kolom kosong sebagai tanpa batas', () => {
    // Arrange
    const minimum = '';
    const maximum = '';

    // Act
    const message = validatePriceRange(minimum, maximum);

    // Assert
    expect(message).toBe('');
  });
});

describe('filterServices', () => {
  test('menemukan jasa dari kata kunci judul, nama talent, atau lokasi tanpa peduli huruf besar', () => {
    // Arrange
    const services = [
      makeService('logo', { title: 'Desain Logo' }),
      makeService('video', { ownerId: 'u2', title: 'Edit Video', location: 'Jakarta' }),
    ];

    // Act
    const byTitle = filterServices(services, users, { query: 'LOGO' });
    const byOwner = filterServices(services, users, { query: 'rizky' });
    const byLocation = filterServices(services, users, { query: '  jakarta ' });

    // Assert
    expect(byTitle.map((item) => item.id)).toEqual(['logo']);
    expect(byOwner.map((item) => item.id)).toEqual(['video']);
    expect(byLocation.map((item) => item.id)).toEqual(['video']);
  });

  test('menggabungkan filter kategori, lokasi, dan rentang harga', () => {
    // Arrange
    const services = [
      makeService('a', { category: 'desain', location: 'Bandung', packages: [{ price: 90000 }] }),
      makeService('b', { category: 'desain', location: 'Bandung', packages: [{ price: 35000 }] }),
      makeService('c', { category: 'video', location: 'Bandung', packages: [{ price: 50000 }] }),
      makeService('d', { category: 'desain', location: 'Jakarta', packages: [{ price: 60000 }] }),
    ];
    const filters = { category: 'desain', region: 'Bandung', minimum: '40000', maximum: '100000' };

    // Act
    const result = filterServices(services, users, filters);

    // Assert
    expect(result.map((item) => item.id)).toEqual(['a']);
  });

  test('hanya menampilkan favorit pengguna saat mode favorit aktif', () => {
    // Arrange
    const services = [makeService('a'), makeService('b'), makeService('c')];
    const filters = { favoritesOnly: true, favorites: ['c', 'a'] };

    // Act
    const result = filterServices(services, users, filters);

    // Assert
    expect(result.map((item) => item.id)).toEqual(['a', 'c']);
  });

  test('mengabaikan harga yang tidak valid dan mengembalikan array kosong bila tidak ada yang cocok', () => {
    // Arrange
    const services = [makeService('a'), makeService('b')];

    // Act
    const invalidPrice = filterServices(services, users, { minimum: 'abc', maximum: '-1' });
    const noMatch = filterServices(services, users, { query: 'tidak ada jasa seperti ini' });
    const emptyList = filterServices([], users, { query: 'logo' });

    // Assert
    expect(invalidPrice).toHaveLength(2);
    expect(noMatch).toEqual([]);
    expect(emptyList).toEqual([]);
  });
});

describe('sortServices', () => {
  const services = [
    makeService('murah', { rating: 3, packages: [{ price: 35000 }] }),
    makeService('mahal', { rating: 4.5, packages: [{ price: 120000 }] }),
    makeService('sedang', { rating: 5, packages: [{ price: 90000 }, { price: 60000 }] }),
  ];

  test('mengurutkan dari harga paket termurah', () => {
    // Arrange
    const sort = 'harga-asc';

    // Act
    const result = sortServices(services, sort);

    // Assert
    expect(result.map((item) => item.id)).toEqual(['murah', 'sedang', 'mahal']);
  });

  test('mengurutkan dari harga tertinggi dan dari rating tertinggi sebagai bawaan', () => {
    // Arrange
    const priceSort = 'harga-desc';
    const unknownSort = 'tidak-dikenal';

    // Act
    const byPrice = sortServices(services, priceSort);
    const byRating = sortServices(services, unknownSort);

    // Assert
    expect(byPrice.map((item) => item.id)).toEqual(['mahal', 'sedang', 'murah']);
    expect(byRating.map((item) => item.id)).toEqual(['sedang', 'mahal', 'murah']);
  });

  test('tidak mengubah array asli dan aman untuk daftar kosong atau rating kosong', () => {
    // Arrange
    const original = [makeService('x', { rating: undefined }), makeService('y', { rating: 2 })];
    const before = original.map((item) => item.id);

    // Act
    const result = sortServices(original, 'rating');
    const empty = sortServices([], 'harga-asc');

    // Assert
    expect(result.map((item) => item.id)).toEqual(['y', 'x']);
    expect(original.map((item) => item.id)).toEqual(before);
    expect(empty).toEqual([]);
  });
});

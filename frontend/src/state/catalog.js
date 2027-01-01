import { servicePrice } from './format';

function toNumber(value) {
  if (value === '' || value === null || value === undefined) {
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return null;
  }
  return number;
}

export function validatePriceRange(minimum, maximum) {
  const low = toNumber(minimum);
  const high = toNumber(maximum);
  if ((minimum !== '' && low === null) || (maximum !== '' && high === null)) {
    return 'Harga harus berupa angka 0 atau lebih.';
  }
  if (low !== null && high !== null && low > high) {
    return 'Harga minimum tidak boleh melebihi harga maksimum.';
  }
  return '';
}

export function filterServices(services, users, filters) {
  const query = (filters.query || '').trim().toLowerCase();
  const low = toNumber(filters.minimum);
  const high = toNumber(filters.maximum);
  const favorites = filters.favorites || [];
  const result = [];

  for (const service of services) {
    if (filters.favoritesOnly && !favorites.includes(service.id)) {
      continue;
    }
    if (query) {
      const owner = users.find((item) => item.id === service.ownerId);
      const ownerName = owner ? owner.name : '';
      const text = `${service.title} ${service.description} ${ownerName} ${service.location}`;
      if (!text.toLowerCase().includes(query)) {
        continue;
      }
    }
    if (filters.category && service.category !== filters.category) {
      continue;
    }
    if (filters.region && service.location !== filters.region) {
      continue;
    }
    const price = servicePrice(service);
    if (low !== null && price < low) {
      continue;
    }
    if (high !== null && price > high) {
      continue;
    }
    result.push(service);
  }
  return result;
}

export function sortServices(services, sort) {
  const sorted = [...services];
  if (sort === 'harga-asc') {
    sorted.sort((a, b) => servicePrice(a) - servicePrice(b));
  } else if (sort === 'harga-desc') {
    sorted.sort((a, b) => servicePrice(b) - servicePrice(a));
  } else {
    sorted.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  }
  return sorted;
}

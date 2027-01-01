import { LuHeart, LuStar } from 'react-icons/lu';
import Button from './Button';
import { Link } from 'react-router-dom';
import { useDemo } from '../state/DemoContext';
import { categoryImages, categoryLabels, imageSrcSet, money, servicePrice } from '../state/format';

export default function ServiceCard({ service }) {
  const { state, user, toggleFavorite } = useDemo();

  const owner = state.users.find(function isOwner(item) {
    return item.id === service.ownerId;
  });

  let rating = 'Baru';
  if (service.reviewCount > 0) rating = service.rating.toFixed(1);

  let favoriteIds = [];
  if (user && state.favorites[user.id]) {
    favoriteIds = state.favorites[user.id];
  }
  const isFavorite = favoriteIds.includes(service.id);

  const canFavorite = Boolean(user) && user.role !== 'admin' && service.available;

  const imageSource = service.image || categoryImages[service.category];
  const categoryLabel = categoryLabels[service.category] || service.category;

  let ownerName = 'Talent SewaSkill';
  if (owner && owner.name) {
    ownerName = owner.name;
  }

  let favoriteVerb = 'Simpan';
  let favoriteIcon = <LuHeart />;
  let favoriteClass = 'favorite-button ';
  if (isFavorite) {
    favoriteVerb = 'Hapus';
    favoriteIcon = <LuHeart fill="currentColor" />;
    favoriteClass = 'favorite-button is-favorite';
  }

  async function handleToggleFavorite() {
    try {
      await toggleFavorite(service.id);
    } catch (error) {
      window.alert(error.message);
    }
  }

  return (
    <article className="service-card">
      <div className="service-card-media">
        <Link to={'/detail-jasa/' + service.id} aria-label={'Lihat ' + service.title}>
          <img
            src={imageSource}
            srcSet={imageSrcSet(imageSource)}
            sizes="(min-width: 992px) 416px, (min-width: 768px) 50vw, calc(100vw - 40px)"
            alt={'Ilustrasi ' + service.title}
            width="640"
            height="426"
            loading="lazy"
          />
        </Link>
        {canFavorite && (
          <Button
            type="button"
            className={favoriteClass}
            aria-label={favoriteVerb + ' favorit ' + service.title}
            aria-pressed={isFavorite}
            onClick={handleToggleFavorite}
          >
            {favoriteIcon}
          </Button>
        )}
        <span className="project-tag">{categoryLabel}</span>
      </div>
      <div className="service-card-copy">
        <p className="service-owner">
          {ownerName} <span>{service.location}</span>
        </p>
        <h2>
          <Link to={'/detail-jasa/' + service.id}>{service.title}</Link>
        </h2>
        <div className="service-card-bottom">
          <span>
            Mulai <strong>{money(servicePrice(service))}</strong>
          </span>
          <span className="rating-label">
            <LuStar /> {rating} <small>({service.reviewCount})</small>
          </span>
        </div>
      </div>
    </article>
  );
}

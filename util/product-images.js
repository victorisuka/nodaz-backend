const sharp = require('sharp');

const PRODUCT_IMAGE_DATA_URL_PATTERN = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/;
const PRODUCT_IMAGE_MAX_WIDTH = 1600;
const PRODUCT_IMAGE_MAX_HEIGHT = 1600;
const PRODUCT_IMAGE_QUALITY = 72;
const SELLER_LOGO_MAX_WIDTH = 720;
const SELLER_LOGO_MAX_HEIGHT = 720;
const SELLER_LOGO_QUALITY = 72;

class ProductImageProcessingError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ProductImageProcessingError';
    }
}

class SellerLogoProcessingError extends Error {
    constructor(message) {
        super(message);
        this.name = 'SellerLogoProcessingError';
    }
}

const optimizeStoredImage = async ({
    imageInput,
    maxWidth,
    maxHeight,
    quality,
    missingMessage,
    invalidFormatMessage,
    decodeMessage,
    processMessage,
    ErrorType
}) => {
    const normalizedValue = typeof imageInput === 'string' ? imageInput.trim() : '';

    if (!normalizedValue) {
        throw new ErrorType(missingMessage);
    }

    if (!normalizedValue.startsWith('data:')) {
        return normalizedValue;
    }

    const matches = normalizedValue.match(PRODUCT_IMAGE_DATA_URL_PATTERN);

    if (!matches) {
        throw new ErrorType(invalidFormatMessage);
    }

    const sourceBuffer = Buffer.from(matches[2], 'base64');

    if (!sourceBuffer.length) {
        throw new ErrorType(decodeMessage);
    }

    try {
        const optimizedBuffer = await sharp(sourceBuffer)
            .rotate()
            .resize({
                width: maxWidth,
                height: maxHeight,
                fit: 'inside',
                withoutEnlargement: true
            })
            .webp({
                quality,
                effort: 4
            })
            .toBuffer();

        return `data:image/webp;base64,${optimizedBuffer.toString('base64')}`;
    } catch (error) {
        throw new ErrorType(processMessage);
    }
};

const optimizeProductImage = async imageInput => {
    return optimizeStoredImage({
        imageInput,
        maxWidth: PRODUCT_IMAGE_MAX_WIDTH,
        maxHeight: PRODUCT_IMAGE_MAX_HEIGHT,
        quality: PRODUCT_IMAGE_QUALITY,
        missingMessage: 'Product photo is missing.',
        invalidFormatMessage: 'Invalid product photo format.',
        decodeMessage: 'Product photo could not be decoded.',
        processMessage: 'Product photo could not be processed.',
        ErrorType: ProductImageProcessingError
    });
};

const optimizeProductImages = imageUrls => Promise.all(imageUrls.map(optimizeProductImage));

const optimizeSellerLogo = logoUrl => optimizeStoredImage({
    imageInput: logoUrl,
    maxWidth: SELLER_LOGO_MAX_WIDTH,
    maxHeight: SELLER_LOGO_MAX_HEIGHT,
    quality: SELLER_LOGO_QUALITY,
    missingMessage: 'Seller logo is missing.',
    invalidFormatMessage: 'Invalid seller logo format.',
    decodeMessage: 'Seller logo could not be decoded.',
    processMessage: 'Seller logo could not be processed.',
    ErrorType: SellerLogoProcessingError
});

module.exports = {
    ProductImageProcessingError,
    SellerLogoProcessingError,
    optimizeProductImages,
    optimizeSellerLogo
};
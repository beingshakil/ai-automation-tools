// Content script to check if page is valid or shows 404
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'checkPage') {
        const result = checkPageValidity();
        sendResponse(result);
    }
    return true;
});

function checkPageValidity() {
    try {
        const bodyText = document.body.innerText.toLowerCase();
        const title = document.title.toLowerCase();
        const metaTags = document.querySelectorAll('meta');
        const contentLength = document.body.innerText.trim().length;

        // Strong 404 indicators - these almost always indicate a real 404 page
        const strong404Indicators = [
            'page not found',
            'error 404',
            '404 error',
            '404 not found',
            'page cannot be found',
            'page does not exist',
            'page was not found',
            'the requested url was not found',
            'this page doesn\'t exist',
            'this page does not exist',
            'page is missing',
            'the page you requested could not be found',
            'we couldn\'t find the page',
            'we could not find the page',
            'the page you are looking for'
        ];

        // Weak indicators - only count if they appear in title or in very short pages
        const weak404Indicators = [
            'not found',
            '404'
        ];

        // Check for strong indicators in body or title
        const hasStrong404 = strong404Indicators.some(indicator =>
            bodyText.includes(indicator) || title.includes(indicator)
        );

        // Check for weak indicators ONLY in title (not in body, to avoid false positives)
        const hasWeak404InTitle = weak404Indicators.some(indicator =>
            title.includes(indicator)
        );

        // Check for weak indicators in body ONLY if page is very short (likely error page)
        const isShortPage = contentLength < 500;
        const hasWeak404InShortBody = isShortPage && weak404Indicators.some(indicator =>
            bodyText.includes(indicator)
        );

        // Check for specific 404 classes or IDs (common in error page templates)
        const has404Element =
            document.querySelector('.error-404') ||
            document.querySelector('.not-found') ||
            document.querySelector('#error-404') ||
            document.querySelector('.page-not-found') ||
            document.querySelector('#page-not-found');

        // Check for HTTP status in meta tags
        let metaStatusCode = null;
        metaTags.forEach(meta => {
            const httpEquiv = meta.getAttribute('http-equiv');
            if (httpEquiv && httpEquiv.toLowerCase() === 'status') {
                const content = meta.getAttribute('content');
                if (content) {
                    metaStatusCode = content.split(' ')[0];
                }
            }
        });

        // Check if page is essentially empty (likely an error page)
        const isVerySmall = contentLength < 100;

        // Check for signs of a content-rich valid page
        const hasSubstantialContent = contentLength > 1000;
        const hasMultipleLinks = document.querySelectorAll('a').length > 10;
        const hasImages = document.querySelectorAll('img').length > 0;
        const hasNavigation = document.querySelector('nav') || document.querySelector('[role="navigation"]');

        // A page is likely valid if it has substantial content with navigation/images
        const looksLikeValidPage = hasSubstantialContent && (hasMultipleLinks || hasImages || hasNavigation);

        // Determine if page is a 404
        let is404 = false;
        let statusCode = '200';

        // Definite 404 conditions
        if (hasStrong404 || has404Element || metaStatusCode === '404') {
            is404 = true;
            statusCode = '404';
        }
        // Probable 404 conditions
        else if (hasWeak404InTitle || hasWeak404InShortBody) {
            // But not if page looks like a valid content page
            if (!looksLikeValidPage) {
                is404 = true;
                statusCode = '404';
            }
        }
        // Empty page condition
        else if (isVerySmall && !looksLikeValidPage) {
            is404 = true;
            statusCode = '500';
        }

        // Final validity check
        const isValid = !is404;

        return {
            isValid: isValid,
            statusCode: isValid ? 'valid' : statusCode
        };
    } catch (error) {
        return {
            isValid: false,
            statusCode: 'Error',
            error: error.message
        };
    }
}

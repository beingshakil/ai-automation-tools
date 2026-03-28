chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'checkUrlIndexed') {
        checkGoogleIndex(request.url)
            .then(indexed => sendResponse({ indexed }))
            .catch(error => {
                console.error('Error checking URL:', error);
                sendResponse({ indexed: false, error: error.message });
            });
        return true; // Keep the message channel open for async response
    }
});

async function checkGoogleIndex(url) {
    try {
        // Use site: operator with the exact URL
        const searchQuery = `site:${url}`;
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`;
        
        console.log('Checking URL:', url);
        console.log('Search URL:', searchUrl);
        
        const response = await fetch(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'Accept-Encoding': 'gzip, deflate, br',
                'DNT': '1',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1'
            }
        });
        
        if (!response.ok) {
            console.error('HTTP error:', response.status, response.statusText);
            return false;
        }
        
        const html = await response.text();
        
        // Check for exact selectors that indicate indexed vs not indexed
        const notIndexedIndicator = html.includes('<p aria-level="3" role="heading"') && 
                                  html.includes('Your search - ') &&
                                  html.includes(' - did not match any documents');
        
        // Look for the exact V9tjod class span element that indicates an indexed result
        const indexedIndicator = html.includes('<span class="V9tjod" jsaction="trigger.mLt3mc">');
        
        console.log('HTML contains indexed indicator:', indexedIndicator);
        console.log('HTML contains not indexed indicator:', notIndexedIndicator);
        
        console.log('URL:', url);
        console.log('Not indexed indicator:', notIndexedIndicator);
        console.log('Indexed indicator:', indexedIndicator);
        
        // Check if URL is not indexed first
        if (notIndexedIndicator) {
            console.log('URL not indexed - found "did not match any documents" message');
            return false;
        }
        
        // Check if URL is indexed
        if (indexedIndicator) {
            console.log('URL is indexed - found results with V9tjod class');
            return true;
        }
        
        // If neither condition is met, assume not indexed
        console.log('URL assumed not indexed - no clear indicators found');
        return false;
        
    } catch (error) {
        console.error('Error checking Google index for', url, ':', error);
        
        // If it's a network error or parsing error, assume not indexed
        return false;
    }
}
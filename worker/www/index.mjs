// www.krillionirl.com sends everyone to the real address, keeping ?join= codes.
export default {
  fetch(request) {
    const url = new URL(request.url)
    return Response.redirect('https://krillionirl.com' + url.pathname + url.search, 301)
  },
}

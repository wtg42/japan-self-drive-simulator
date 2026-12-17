use laravel::foundation::ApplicationBuilder;
use laravel::view::Html;

pub fn configure() -> ApplicationBuilder {
    laravel::Application::configure().with_routing(|routing, _| {
        routing.web(|router| {
            router.get("/", index);
            router.get("/play", play);
        });
        routing.health("/up");
    })
}

async fn index() -> Html {
    Html::raw(include_str!("../resources/lessons.html"))
}

async fn play() -> Html {
    Html::raw(include_str!("../resources/game.html"))
}
